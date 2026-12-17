// Wochenwechsel im Wochenboard (r14-ws, N266, E36): ändert sich die Woche des gewählten Elements, während das Board es zeigt
// (‹ › in den Details, schnelles Tippen, Rückgängig), gleitet das Element aus seiner alten Stelle in die neue Zelle; das Board
// scrollt nur, wo die neue Stelle das Bild verließe, und dann genau so weit, dass das Element am Rand steht (REVEAL_BOTTOM 80 über
// dem Fuß, REVEAL_TOP 16 unter den Köpfen), Schritt für Schritt. Vorher hielt der Lese-Anker das Element auf seiner Bildschirm-
// stelle: jeder Schritt scrollte das Board um eine ganze Woche, und alle Zeilen glitten so weit (Probe am Stand cc1862a: 1796, 854,
// 1558, 320 und 910 px in fünf Schritten, Nachweis r14-ws).
//
// Gemessen wird je Frame NACH allen Frame-Rückrufen (ResizeObserver einer versteckten Probe, wie r12-p07 recordFrames): Reanimated
// schreibt Element, Zeilen und Bildlauf in eigenen Rückrufen desselben Frames, eine Lesung dazwischen sähe einen halben Frame.
// Zeiten (Endstand nach 250 ms) prüft nur der Zwilling „· Zeit“ (@timing); der normale Fall prüft Lage, Bildlauf und Zwischenbilder.
// Nachbesserung (Prüfung 1): am Rand fixiert heißt in JEDEM Frame – ein Element, das schon am Rand steht, bleibt bei weiteren
// Schritten auf ± 1 px stehen (R14-WS-G3), bei schnellen Schritten (› oder Strg+Umschalt+↓ zu 60 ms) höchstens 8 px neben der
// Linie und nie unter dem Fuß (R14-WS-B1, B2); am Touch steht die Linie 12 px über dem schwebenden Paar (R14-WS-G2); das
// gleitende Element liegt in jedem Frame über den anderen Elementen (R14-WS-G1).

import { writeFileSync } from 'node:fs';

import type { CDPSession, Locator, Page } from '@playwright/test';

import { CLICK_HOLD_MS, expect, gotoReady, isTimingRun, onScreen, test, timedMouse, TIMING_TWINS } from './fixtures';
import { boardBesidePanel } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
/** Room above and below a card the board keeps at the edge (core/layout/weekStep REVEAL_TOP, REVEAL_BOTTOM). */
const REVEAL_TOP = 16;
const REVEAL_BOTTOM = 80;
/** The column heads stand inside the scroll area at its top (ColumnHeader COLUMN_HEADER_H). */
const HEADS = 44;
const CHOSEN = 'ws-chosen';

/** One frame: the chosen card's screen box (null = not mounted), its week, effective opacity, the scroll and the rows' view. */
interface Shot {
  t: number;
  top: number | null;
  bottom: number | null;
  week: string | null;
  op: number;
  scroll: number;
  /** Screen y where the rows' view begins (under the heads) and ends. */
  viewTop: number;
  viewBottom: number;
  /** Points of the card (of nine, in view) where another card lies on top of it; only with `cover`. */
  covered: number;
}

/** Air the board keeps between the card's foot and the floating pair's top at the touch (core weekStepBottomRoom, FAB_TOAST_GAP). */
const FAB_AIR = 12;

const touchProject = () => !!test.info().project.use.hasTouch;
const weekOf = (n: number) => `2026-W${String(n).padStart(2, '0')}`;

/**
 * A board of short rows: three columns, weeks 36 to 52, one or two cards per cell; the chosen card („Wanderer“) in the first column
 * of `chosenWeek` with a neighbour below it. Written into the database, then the board loads again (current week KW 41 on top).
 * `compartments`: the first column with „Uni“ and „Arbeit“ – 'last': its cards in „Uni“, the chosen one in „Arbeit“ (Anf. 2);
 * 'first': the chosen one in „Uni“ above the others in „Arbeit“, rendered before them (R14-WS-G1, as „Heute“ above the rest).
 */
async function shortRows(page: Page, chosenWeek = 41, compartments: false | 'first' | 'last' = false): Promise<void> {
  const now = Date.now();
  const columns: Record<string, unknown>[] = ['Projekte', 'Termine', 'Haushalt'].map((name, i) => ({ id: `ws-col-${i + 1}`, name, colorKey: ['blue', 'green', 'violet'][i], order: i, createdAt: now, updatedAt: now }));
  if (compartments) Object.assign(columns[0], { slots: [{ id: 'ws-f1', label: 'Uni' }, { id: 'ws-f2', label: 'Arbeit' }], slotMode: 'free' });
  const [othersIn, chosenIn] = compartments === 'first' ? ['ws-f2', 'ws-f1'] : ['ws-f1', 'ws-f2'];
  const items: Record<string, unknown>[] = [];
  for (let w = 36; w <= 52; w++) {
    const week = weekOf(w);
    columns.forEach((c, i) => {
      const count = (w + i) % 3 === 0 ? 2 : 1;
      for (let k = 0; k < count; k++) items.push({ id: `ws-${w}-${i}-${k}`, title: `${c.name} ${w}.${k + 1}`, columnId: c.id, week, sortKey: `a${k + 1}`, createdAt: now, updatedAt: now, ...(compartments && i === 0 ? { slotId: othersIn } : {}) });
    });
  }
  items.push({ id: CHOSEN, title: 'Wanderer', columnId: 'ws-col-1', week: weekOf(chosenWeek), sortKey: 'a0', createdAt: now, updatedAt: now, ...(compartments ? { slotId: chosenIn } : {}) });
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
    { items, columns },
  );
  await gotoReady(page, '/');
  await expect(page.locator(`${SCENE} [data-itemid="${CHOSEN}"][data-inline="1"]`)).toBeVisible();
}

const card = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const details = (page: Page) => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const nextWeek = (page: Page) => details(page).getByRole('button', { name: 'Woche vor', exact: true });
const prevWeek = (page: Page) => details(page).getByRole('button', { name: 'Woche zurück', exact: true });

/** Chooses the card (a click or a tap near its left edge), leaves its title, waits until the details stand. */
async function choose(page: Page, id: string): Promise<void> {
  const c = await onScreen(card(page, id), { inset: { top: 100, bottom: 60 } });
  const b = (await c.boundingBox())!;
  if (touchProject()) await page.touchscreen.tap(b.x + 14, b.y + b.height / 2);
  else await page.mouse.click(b.x + 14, b.y + b.height / 2);
  await expect(page).toHaveURL(new RegExp(`item=${id}`));
  // a click opens the title for writing (r12s/p10): leave it, the choice stays (Esc without a field would end the choice)
  if (await page.evaluate(() => ['TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName ?? ''))) await page.keyboard.press('Escape');
  await expect(nextWeek(page)).toBeVisible();
  // R14-REL10-T (since r14-gl1, „Weg b“): beside the details (Tablet 1024) the board takes its new width only once the panel
  // stands – its columns glide narrower up to 0.5 s after the choice and the rows above are measured anew (scrollTop jumped by
  // 390–582 px, the card itself stayed). Wait for the board beside its panel first, as the GL1 specs do
  await boardBesidePanel(page);
  await settle(page, id);
}

/** Waits until the card and the board's scroll stood still for six frames. */
async function settle(page: Page, id: string): Promise<void> {
  await page.waitForFunction(
    (itemId) => {
      const w = window as unknown as { __wsSettle?: { key: string; n: number } };
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const el = scene.querySelector<HTMLElement>(`[data-itemid="${itemId}"][data-inline="1"]`);
      const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'));
      const key = `${Math.round(el?.getBoundingClientRect().top ?? -1)}|${Math.round(scroll?.scrollTop ?? -1)}`;
      const s = w.__wsSettle;
      w.__wsSettle = s && s.key === key ? { key, n: s.n + 1 } : { key, n: 0 };
      return w.__wsSettle.n >= 6;
    },
    id,
    { polling: 'raf', timeout: 5000 },
  );
}

/** The board's scroll area and its rows' view on screen (under the heads, above its foot). */
async function view(page: Page): Promise<{ scroll: number; top: number; bottom: number }> {
  return page.evaluate((heads) => {
    const scene = document.querySelector('[data-tabscene="active"]')!;
    const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'))!;
    const r = scroll.getBoundingClientRect();
    return { scroll: scroll.scrollTop, top: r.top + heads, bottom: r.top + scroll.clientHeight };
  }, HEADS);
}

/** Scrolls the board so that the card's top stands at `screenTop` (an input of the test, not of the board's own). */
async function placeCard(page: Page, id: string, screenTop: number): Promise<void> {
  await page.evaluate(
    ({ itemId, y }) => {
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'))!;
      const el = scene.querySelector<HTMLElement>(`[data-itemid="${itemId}"][data-inline="1"]`)!;
      scroll.scrollTop += el.getBoundingClientRect().top - y;
    },
    { itemId: id, y: screenTop },
  );
  await settle(page, id);
}

/**
 * Where the card's foot stands when the board fixes it at the foot: REVEAL_BOTTOM above the view's foot, at the touch 12 px above the
 * floating pair's top where that is higher (R14-WS-G2) – read from the screen, not from the board's numbers.
 */
async function footLine(page: Page): Promise<number> {
  const v = await view(page);
  const fab = await page.evaluate(() => {
    const el = [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-createfab="task"]')].find((e) => e.getBoundingClientRect().height > 0);
    return el ? el.getBoundingClientRect().top : null;
  });
  return Math.min(v.bottom - REVEAL_BOTTOM, fab === null ? Infinity : fab - FAB_AIR);
}

/** Records every frame while `action` runs and `ms` after it (read after all frame callbacks, before the paint). */
async function record(page: Page, id: string, action: () => Promise<void>, ms = 600, cover = false): Promise<Shot[]> {
  await page.evaluate(
    ({ itemId, heads, withCover }) => {
      const w = window as unknown as { __ws: { on: boolean; frames: Shot[]; t0: number } };
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'))!;
      w.__ws = { on: true, frames: [], t0: performance.now() };
      /** Points of the card where another board card is the topmost element (outside the view or under a panel: not counted). */
      const coveredPoints = (el: HTMLElement, r: DOMRect, a: DOMRect): number => {
        let n = 0;
        for (const fx of [0.2, 0.5, 0.8])
          for (const fy of [0.25, 0.5, 0.75]) {
            const x = r.left + r.width * fx;
            const y = r.top + r.height * fy;
            if (y < a.top + heads || y > a.top + scroll.clientHeight) continue;
            const other = document.elementFromPoint(x, y)?.closest('[data-itemid][data-inline="1"]');
            if (other && other !== el && !el.contains(other)) n++;
          }
        return n;
      };
      const tick = (ts: number) => {
        const el = scene.querySelector<HTMLElement>(`[data-itemid="${itemId}"][data-inline="1"]`);
        let op = 0;
        if (el) {
          op = 1;
          for (let n: HTMLElement | null = el; n && n !== scroll; n = n.parentElement) op *= Number(getComputedStyle(n).opacity);
        }
        const r = el?.getBoundingClientRect();
        const a = scroll.getBoundingClientRect();
        w.__ws.frames.push({
          covered: withCover && el && r ? coveredPoints(el, r, a) : 0,
          t: Math.round(ts - w.__ws.t0),
          top: r ? Math.round(r.top * 10) / 10 : null,
          bottom: r ? Math.round(r.bottom * 10) / 10 : null,
          week: (el?.closest('[data-boardweek]') as HTMLElement | null)?.dataset.boardweek ?? null,
          op: Math.round(op * 100) / 100,
          scroll: Math.round(scroll.scrollTop * 10) / 10,
          viewTop: a.top + heads,
          viewBottom: a.top + scroll.clientHeight,
        });
      };
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;left:0;top:0;height:1px;width:1px;visibility:hidden;pointer-events:none';
      document.body.appendChild(probe);
      let frameTs = 0;
      const observer = new ResizeObserver(() => {
        if (!w.__ws.on) {
          observer.disconnect();
          probe.remove();
          return;
        }
        if (frameTs > 0) tick(frameTs);
      });
      observer.observe(probe);
      const frame = (ts: number) => {
        if (!w.__ws.on) return;
        frameTs = ts;
        probe.style.width = probe.style.width === '1px' ? '2px' : '1px';
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },
    { itemId: id, heads: HEADS, withCover: cover },
  );
  await action();
  await page.waitForTimeout(ms);
  return page.evaluate(() => {
    const w = window as unknown as { __ws: { on: boolean; frames: Shot[] } };
    w.__ws.on = false;
    return w.__ws.frames;
  });
}

/** Presses „Woche vor“ / „Woche zurück“ (a tap at the touch). */
async function press(page: Page, button: Locator): Promise<void> {
  if (touchProject()) await button.tap();
  else await button.click();
}

/** The card's content y in a frame (screen top plus the scroll): its way through the board, whatever the scroll does. */
const contentTop = (s: Shot) => (s.top ?? NaN) + s.scroll;

/** Frames in which the card stands strictly between its content place before and after (the glide, not a jump). */
function between(frames: Shot[], from: number, to: number): number {
  const lo = Math.min(from, to) + 2;
  const hi = Math.max(from, to) - 2;
  return frames.filter((f) => f.top !== null && contentTop(f) > lo && contentTop(f) < hi).length;
}

/** In every frame the card is there and at full strength – it glides, it never vanishes or fades (E36 1, P07N-B3 not for it). */
function expectAlwaysShown(frames: Shot[], label: string): void {
  const gone = frames.filter((f) => f.top === null || f.op < 0.99);
  expect(gone.length, `${label}: frames without the card at full strength (${gone.slice(0, 3).map((f) => `${f.t} ms op ${f.op}`).join(', ')})`).toBe(0);
}

/**
 * In every frame the card's foot (`edge` 'foot') or top ('top') stands at most `tol` px from `line` – a card fixed at the edge stays
 * there while the board scrolls under it (E36 3, 4) – and its foot never below the view's foot.
 */
function expectFixed(frames: Shot[], edge: 'foot' | 'top', line: number, tol: number, label: string): void {
  const off = frames.filter((f) => f.top !== null).map((f) => ({ t: f.t, d: (edge === 'foot' ? f.bottom! : f.top!) - line, below: f.bottom! - f.viewBottom }));
  const worst = off.reduce((m, o) => (Math.abs(o.d) > Math.abs(m.d) ? o : m), { t: 0, d: 0, below: 0 });
  expect(Math.abs(worst.d), `${label}: at most ${tol} px off the line in every frame (worst ${worst.d.toFixed(1)} px at ${worst.t} ms)`).toBeLessThanOrEqual(tol);
  const out = off.filter((o) => o.below > 0.5);
  expect(out.length, `${label}: frames with its foot below the view's foot (${out.slice(0, 3).map((o) => `${o.t} ms +${o.below.toFixed(1)}`).join(', ')})`).toBe(0);
}

/** Taps (touch) or clicks (mouse) the point at 0, 60, 120 … ms – the input keeps its rhythm whatever the page does (L-42). */
async function rapid(page: Page, at: { x: number; y: number }, count: number, gapMs: number): Promise<void> {
  if (!touchProject()) {
    const mouse = await timedMouse(page);
    for (let i = 0; i < count; i++) await mouse.click(at.x, at.y, i * gapMs);
    await mouse.detach();
    return;
  }
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const start = Date.now();
  const send = async (type: 'touchStart' | 'touchEnd', ms: number) => {
    const ahead = start + ms - Date.now();
    if (ahead > 0) await new Promise((resolve) => setTimeout(resolve, ahead));
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: at.x, y: at.y }], timestamp: (start + ms) / 1000 });
  };
  for (let i = 0; i < count; i++) {
    await send('touchStart', i * gapMs);
    await send('touchEnd', i * gapMs + CLICK_HOLD_MS);
  }
  await cdp.detach();
}

/**
 * Strg+Umschalt+↓ at 0, 60, 120 … ms, each a whole press with its modifiers (as Playwright's `press` and a hand that presses again):
 * the modifiers' own keydowns reach the board in the middle of a glide (R14-WS-B1). Stamped through CDP (L-42).
 */
async function rapidKeys(page: Page, count: number, gapMs: number): Promise<void> {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  const start = Date.now();
  const CTRL = 2;
  const SHIFT = 8;
  const key = async (type: 'rawKeyDown' | 'keyUp', k: { key: string; code: string; vk: number }, modifiers: number, ms: number) => {
    const ahead = start + ms - Date.now();
    if (ahead > 0) await new Promise((resolve) => setTimeout(resolve, ahead));
    await cdp.send('Input.dispatchKeyEvent', { type, key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers, timestamp: (start + ms) / 1000 });
  };
  const ctrl = { key: 'Control', code: 'ControlLeft', vk: 17 };
  const shift = { key: 'Shift', code: 'ShiftLeft', vk: 16 };
  const down = { key: 'ArrowDown', code: 'ArrowDown', vk: 40 };
  for (let i = 0; i < count; i++) {
    const t = i * gapMs;
    await key('rawKeyDown', ctrl, CTRL, t);
    await key('rawKeyDown', shift, CTRL | SHIFT, t);
    await key('rawKeyDown', down, CTRL | SHIFT, t);
    await key('keyUp', down, CTRL | SHIFT, t + 30);
    await key('keyUp', shift, CTRL, t + 30);
    await key('keyUp', ctrl, 0, t + 30);
  }
  await cdp.detach();
}

// r14-bf (Auftrag runde14-1.1-marke-1 Paket BF requirement 4, P70): the line in the scroll bar's lane goes with the board – each piece
// of the lane glides as its row does (layoutMotion useRowGlide); before, it stood at the goal while the board still glided. Read in one
// frame: both boxes are drawn from values of the same mapper pass (a state of the frame, no bound on time).
test.describe('Wochenwechsel im Board: die Linie in der Bahn der Bildlaufleiste gleitet mit', { tag: ['@desktop', '@board'] }, () => {
  test('in jedem gelesenen Bild steht jedes Stück der Bahn auf der Höhe seiner Woche (± 1 px); davor und danach auch', async ({ page }) => {
    await shortRows(page);
    await choose(page, CHOSEN);
    const lane = await page.evaluate(() => {
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const pieces = [...scene.querySelectorAll<HTMLElement>('[data-barlane] > div > div')];
      const rows = [...scene.querySelectorAll<HTMLElement>('[data-boardweek]')];
      return { pieces: pieces.length, rows: rows.length };
    });
    expect(lane.pieces, 'a piece per mounted row').toBe(lane.rows);
    await page.evaluate(() => {
      const w = window as unknown as { __lane: { diff: number; tops: string }[]; __laneOn: boolean };
      w.__lane = [];
      w.__laneOn = true;
      const scene = document.querySelector('[data-tabscene="active"]')!;
      // the place a style draws: its top and height and the offset of its transform (both as Reanimated writes them in one pass)
      const place = (e: HTMLElement) => {
        const shift = /translateY\(([-\d.]+)px\)/.exec(e.style.transform)?.[1] ?? '0';
        return [parseFloat(e.style.top) + parseFloat(shift), parseFloat(e.style.height)];
      };
      const read = () => {
        const pieces = [...scene.querySelectorAll<HTMLElement>('[data-barlane] > div > div')].map(place);
        const rows = [...scene.querySelectorAll<HTMLElement>('[data-boardweek]')].map(place);
        if (pieces.length === rows.length) {
          const diff = Math.max(...pieces.map((p, i) => Math.max(Math.abs(p[0] - rows[i][0]), Math.abs(p[1] - rows[i][1]))));
          w.__lane.push({ diff, tops: rows.map((r) => r[0].toFixed(1)).join(',') });
        }
        if (w.__laneOn) requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    });
    await press(page, nextWeek(page));
    await page.waitForTimeout(700);
    const seen = await page.evaluate(() => {
      const w = window as unknown as { __lane: { diff: number; tops: string }[]; __laneOn: boolean };
      w.__laneOn = false;
      return w.__lane;
    });
    // counter-case: the rows were really on their way in some of the frames
    expect(new Set(seen.map((s) => s.tops)).size, 'frames with rows on their way').toBeGreaterThanOrEqual(4);
    const worst = Math.max(...seen.map((s) => s.diff));
    expect(worst, `worst distance of a piece to its row: ${worst.toFixed(2)} px`).toBeLessThanOrEqual(1);
  });
});

for (const [label, tags] of [
  ['Maus 1440', ['@desktop']],
  ['Tablet 1024', ['@tablet']],
  ['iPad hoch 820', ['@ipad']],
] as const) {
  test.describe(`Wochenwechsel im Board, ${label}`, { tag: [...tags, '@board', '@details'] }, () => {
    test('im Bild: das Element gleitet in die nächste Woche, das Board bewegt sich nicht (E36 1, 2)', async ({ page }) => {
      await shortRows(page);
      await choose(page, CHOSEN);
      const before = await view(page);
      const start = (await card(page, CHOSEN).boundingBox())!;
      const frames = await record(page, CHOSEN, () => press(page, nextWeek(page)));
      const last = frames.at(-1)!;
      expect(last.week, 'the card stands in the next week').toBe(weekOf(42));
      expect(last.bottom!, 'the new place lies in view – the case of this test').toBeLessThanOrEqual(before.bottom - REVEAL_BOTTOM);
      for (const f of frames) expect(Math.abs(f.scroll - before.scroll), `${f.t} ms: the board stays (scrollY ± 1)`).toBeLessThanOrEqual(1);
      expectAlwaysShown(frames, 'im Bild');
      expect(between(frames, start.y + before.scroll, contentTop(last)), 'frames between the old and the new place (the glide)').toBeGreaterThanOrEqual(3);
    });

    test('in ein Fach: das Element gleitet in sein Fach der nächsten Woche, die Zeilen wachsen und schrumpfen mit (Anf. 2)', async ({ page }) => {
      await shortRows(page, 41, 'last');
      await choose(page, CHOSEN);
      const start = (await card(page, CHOSEN).boundingBox())!;
      const s0 = (await view(page)).scroll;
      const rowH = async (w: number) => (await page.locator(`${SCENE} [data-boardweek="${weekOf(w)}"]`).boundingBox())!.height;
      const [h41, h42] = [await rowH(41), await rowH(42)];
      const frames = await record(page, CHOSEN, () => press(page, nextWeek(page)));
      const last = frames.at(-1)!;
      expect(last.week).toBe(weekOf(42));
      expectAlwaysShown(frames, 'Fach');
      expect(between(frames, start.y + s0, contentTop(last)), 'frames between the old and the new place').toBeGreaterThanOrEqual(3);
      // in „Arbeit“, below the cards of „Uni“ in its new cell
      const uni = await page.locator(`${SCENE} [data-boardweek="${weekOf(42)}"] [data-itemid^="ws-42-0-"][data-inline="1"]`).evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().bottom)));
      expect(last.top!, 'below „Uni“').toBeGreaterThan(uni);
      // the new row grew with it (the old one keeps its height: the empty „Arbeit“ stays as a narrow row)
      expect(await rowH(42), 'its new row grew').toBeGreaterThan(h42);
      expect(await rowH(41), 'its old row grew not').toBeLessThanOrEqual(h41);
    });

    test('unterer Rand: der Bildlauf folgt genau so weit, dass das Element 80 px über dem Fuß steht, Schritt für Schritt (E36 3)', async ({ page }) => {
      await shortRows(page);
      await choose(page, CHOSEN);
      const v = await view(page);
      const line = await footLine(page);
      const h = (await card(page, CHOSEN).boundingBox())!.height;
      // its foot 100 px above the view's foot: the next week's place lies below the fixing line
      await placeCard(page, CHOSEN, v.bottom - 100 - h);
      for (const [i, week] of [42, 43].entries()) {
        const from = (await card(page, CHOSEN).boundingBox())!;
        const s0 = (await view(page)).scroll;
        const frames = await record(page, CHOSEN, () => press(page, nextWeek(page)));
        const last = frames.at(-1)!;
        expect(last.week, `step ${i + 1}: in KW ${week}`).toBe(weekOf(week));
        expect(Math.abs(last.bottom! - line), `step ${i + 1}: its foot at the fixing line (${REVEAL_BOTTOM} px above the view's foot, at the touch ${FAB_AIR} px above the pair; ± 3)`).toBeLessThanOrEqual(3);
        expect(last.scroll, `step ${i + 1}: the board scrolled down`).toBeGreaterThan(s0 + 1);
        expectAlwaysShown(frames, `step ${i + 1}`);
        expect(between(frames, from.y + s0, contentTop(last)), `step ${i + 1}: frames between the old and the new place`).toBeGreaterThanOrEqual(3);
        // the scroll glides too (no jump): frames strictly between its start and its end
        expect(frames.filter((f) => f.scroll > s0 + 1 && f.scroll < last.scroll - 1).length, `step ${i + 1}: the scroll glides`).toBeGreaterThanOrEqual(3);
        // R14-WS-G3: fixed already, it stands still in every frame of the next step while the board scrolls under it (± 1)
        if (i === 1) expectFixed(frames, 'foot', line, 1, `step ${i + 1}, fixed at the foot`);
      }
    });

    test('am Touch: das fixierte Element steht 12 px über dem schwebenden Paar, nie daran (R14-WS-G2)', async ({ page }) => {
      test.skip(!touchProject(), 'the floating pair stands only at the touch');
      await shortRows(page);
      await choose(page, CHOSEN);
      const v = await view(page);
      const h = (await card(page, CHOSEN).boundingBox())!.height;
      await placeCard(page, CHOSEN, v.bottom - 100 - h);
      await press(page, nextWeek(page));
      await settle(page, CHOSEN);
      const fab = (await page.locator(`${SCENE} [data-createfab="task"]`).filter({ visible: true }).first().boundingBox())!;
      const c = (await card(page, CHOSEN).boundingBox())!;
      expect(Math.abs(fab.y - (c.y + c.height) - FAB_AIR), `its foot ${FAB_AIR} px above the pair's top (± 1)`).toBeLessThanOrEqual(1);
    });

    test('oberer Rand: eine Woche zurück, der Bildlauf hält das Element 16 px unter den Köpfen (E36 3)', async ({ page }) => {
      await shortRows(page, 44);
      await choose(page, CHOSEN);
      const v = await view(page);
      await placeCard(page, CHOSEN, v.top + 30);
      for (const [i, week] of [43, 42].entries()) {
        const from = (await card(page, CHOSEN).boundingBox())!;
        const s0 = (await view(page)).scroll;
        const frames = await record(page, CHOSEN, () => press(page, prevWeek(page)));
        const last = frames.at(-1)!;
        expect(last.week, `step ${i + 1}: in KW ${week}`).toBe(weekOf(week));
        expect(Math.abs(last.top! - (last.viewTop + REVEAL_TOP)), `step ${i + 1}: its top ${REVEAL_TOP} px under the heads (± 3)`).toBeLessThanOrEqual(3);
        expect(last.scroll, `step ${i + 1}: the board scrolled up`).toBeLessThan(s0 - 1);
        expectAlwaysShown(frames, `step ${i + 1} zurück`);
        expect(between(frames, from.y + s0, contentTop(last)), `step ${i + 1}: frames between the old and the new place`).toBeGreaterThanOrEqual(3);
        // fixed already: still in every frame of the next step (± 1), as at the foot (R14-WS-G3)
        if (i === 1) expectFixed(frames, 'top', v.top + REVEAL_TOP, 1, `step ${i + 1}, fixed at the top`);
      }
    });

    test('zurück in ein oberes Fach: das gleitende Element liegt in jedem Frame über den Elementen der Zielzelle (R14-WS-G1)', async ({ page }) => {
      // the chosen card in „Uni“ of KW 42; in KW 41 the column's cards stand in „Arbeit“ below „Uni“ – rendered after the chosen card,
      // its way up passes over them (as a step back into „Heute“ passes over the current week's cards)
      await shortRows(page, 42, 'first');
      await choose(page, CHOSEN);
      const frames = await record(page, CHOSEN, () => press(page, prevWeek(page)), 600, true);
      const last = frames.at(-1)!;
      expect(last.week).toBe(weekOf(41));
      expectAlwaysShown(frames, 'zurück ins Fach');
      // the way passes over the cards of KW 41 („Arbeit“): the glide is there …
      const arbeit = await page.locator(`${SCENE} [data-boardweek="${weekOf(41)}"] [data-itemid^="ws-41-0-"][data-inline="1"]`).evaluateAll((els) => Math.max(...els.map((e) => e.getBoundingClientRect().bottom)));
      expect(frames.some((f) => f.top !== null && f.top < arbeit && f.bottom! > last.bottom!), 'frames on the way over the cards of „Arbeit“').toBe(true);
      // … and in no frame does another card lie on top of it
      const under = frames.filter((f) => f.covered > 0);
      expect(under.length, `frames with another card on top of it (${under.slice(0, 3).map((f) => `${f.t} ms ${f.covered}/9`).join(', ')})`).toBe(0);
    });

    test('fünf Schritte mit Strg+Umschalt+↓ zu je 60 ms: in jedem Frame am unteren Rand, nie darunter (R14-WS-B1, Anf. 3)', async ({ page }) => {
      await shortRows(page);
      await choose(page, CHOSEN);
      const v = await view(page);
      const line = await footLine(page);
      const h = (await card(page, CHOSEN).boundingBox())!.height;
      await placeCard(page, CHOSEN, v.bottom - 100 - h);
      // one step first: it stands at the foot, every further one keeps it there
      await press(page, nextWeek(page));
      await settle(page, CHOSEN);
      // the keys reach the board through the focused card (as after a click on it and Tab)
      await page.evaluate((id) => document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-itemid="${id}"][tabindex]`)?.focus(), CHOSEN);
      const frames = await record(page, CHOSEN, () => rapidKeys(page, 5, 60), 700);
      const last = frames.at(-1)!;
      expect(last.week, 'five weeks on').toBe(weekOf(47));
      expect(Math.abs(last.bottom! - line), 'at the fixing line at the end (± 3)').toBeLessThanOrEqual(3);
      expectAlwaysShown(frames, 'fünf Tasten');
      expectFixed(frames, 'foot', line, 8, 'fünf Tasten');
    });

    for (const twin of TIMING_TWINS)
      test(twin.title('fünf Schritte zu je 60 ms: ohne Flackern zum richtigen Endstand, am unteren Rand fixiert (E36 4, Anf. 3)'), twin.details(), async ({ page }) => {
        await shortRows(page);
        await choose(page, CHOSEN);
        const v = await view(page);
        const line = await footLine(page);
        const h = (await card(page, CHOSEN).boundingBox())!.height;
        await placeCard(page, CHOSEN, v.bottom - 100 - h);
        // Nachbesserung (R14-WS-B1, B2): one step first – fixed at the foot, it stays there in every frame of the five quick ones
        await press(page, nextWeek(page));
        await settle(page, CHOSEN);
        const b = (await nextWeek(page).boundingBox())!;
        const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        let lastPress = 0;
        const frames = await record(
          page,
          CHOSEN,
          async () => {
            await rapid(page, at, 5, 60);
            lastPress = await page.evaluate(() => performance.now() - (window as unknown as { __ws: { t0: number } }).__ws.t0);
          },
          700,
        );
        const last = frames.at(-1)!;
        expect(last.week, 'five weeks on').toBe(weekOf(47));
        expect(Math.abs(last.bottom! - line), 'its foot at the fixing line (± 3)').toBeLessThanOrEqual(3);
        expectAlwaysShown(frames, 'fünf Schritte');
        expectFixed(frames, 'foot', line, 8, 'fünf Schritte');
        // no step back: the card's way through the board only goes forward (a jump back to an old place would be a flicker)
        const ways = frames.filter((f) => f.top !== null).map(contentTop);
        for (let i = 1; i < ways.length; i++) expect(ways[i], `frame ${i}: no way back`).toBeGreaterThanOrEqual(ways[i - 1] - 1);
        if (isTimingRun()) {
          // at rest at the right place at most 250 ms after the last press (E36 4)
          const still = frames.find((f) => f.t >= lastPress + 250);
          expect(still, 'a frame 250 ms after the last press').toBeDefined();
          expect(Math.abs(contentTop(still!) - contentTop(last)), 'at its place after 250 ms').toBeLessThanOrEqual(1);
          expect(Math.abs(still!.scroll - last.scroll), 'the scroll at its place after 250 ms').toBeLessThanOrEqual(1);
        }
      });

    test('Rückgängig nach dem Schritt: dieselbe Bewegung zurück (E36 1 „Dasselbe gilt rückwärts“)', async ({ page }) => {
      await shortRows(page);
      await choose(page, CHOSEN);
      const home = (await card(page, CHOSEN).boundingBox())!;
      const s0 = (await view(page)).scroll;
      await press(page, nextWeek(page));
      await settle(page, CHOSEN);
      const frames = await record(page, CHOSEN, () => page.keyboard.press('Control+z'));
      const last = frames.at(-1)!;
      expect(last.week).toBe(weekOf(41));
      expect(Math.abs(last.top! - home.y), 'back at its place').toBeLessThanOrEqual(1);
      for (const f of frames) expect(Math.abs(f.scroll - s0), `${f.t} ms: the board stays`).toBeLessThanOrEqual(1);
      expectAlwaysShown(frames, 'Rückgängig');
      expect(between(frames, contentTop(frames[0]), contentTop(last)), 'frames between the two places').toBeGreaterThanOrEqual(3);
    });
  });
}

test.describe('Wochenwechsel im Board, Bewegung reduzieren', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.use({ reducedMotion: 'reduce' });

  test('reduzierte Bewegung: das Element steht sofort an der neuen Stelle, der Bildlauf springt ohne Gleiten (E36 6)', async ({ page }) => {
    await shortRows(page);
    await choose(page, CHOSEN);
    const v = await view(page);
    const h = (await card(page, CHOSEN).boundingBox())!.height;
    await placeCard(page, CHOSEN, v.bottom - 100 - h);
    const from = (await card(page, CHOSEN).boundingBox())!;
    const s0 = (await view(page)).scroll;
    const line = await footLine(page);
    const frames = await record(page, CHOSEN, () => press(page, nextWeek(page)));
    const last = frames.at(-1)!;
    expect(last.week).toBe(weekOf(42));
    expect(Math.abs(last.bottom! - line), 'at the foot as with motion').toBeLessThanOrEqual(3);
    expect(between(frames, from.y + s0, contentTop(last)), 'no frame between the old and the new place').toBe(0);
    expect(frames.filter((f) => f.scroll > s0 + 1 && f.scroll < last.scroll - 1).length, 'no frame of a gliding scroll').toBe(0);
  });
});

test.describe('Wochenwechsel im Board, Beispieldaten (Ursache N266)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('fünf Schritte durch hohe Wochen: das Element steht nach jedem Schritt am unteren Rand, das Board scrollt nur so weit', async ({ page }) => {
    await gotoReady(page, '/');
    const first = await onScreen(page.locator(`${SCENE} [data-boardweek="2026-W41"] [data-itemid][data-inline="1"]`), { inset: { top: 150, bottom: 150 } });
    const id = (await first.getAttribute('data-itemid'))!;
    await choose(page, id);
    const log: string[] = [];
    for (let i = 1; i <= 5; i++) {
      const from = (await card(page, id).boundingBox())!;
      const s0 = (await view(page)).scroll;
      const frames = await record(page, id, () => press(page, nextWeek(page)));
      const last = frames.at(-1)!;
      log.push(`step ${i}: card ${Math.round(from.y)} → ${last.top} (screen), scroll ${Math.round(s0)} → ${last.scroll} (+${Math.round(last.scroll - s0)}), week ${last.week}`);
      expect(last.week, `step ${i}`).toBe(weekOf(41 + i));
      // the seed's weeks are taller than the view: every step leaves it below – fixed at the foot
      expect(Math.abs(last.bottom! - (last.viewBottom - REVEAL_BOTTOM)), `step ${i}: at the foot (± 3)`).toBeLessThanOrEqual(3);
      expectAlwaysShown(frames, `step ${i}`);
    }
    // the measure for the Nachweis (r14-ws requirement 1)
    if (process.env.WS_LOG) writeFileSync(process.env.WS_LOG, log.join('\n'));
  });
});
