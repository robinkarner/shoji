// Paket r13-u9 – leere Fächer schmal, nur die Zielzelle geht auf (Auftrag runde13-oberflaeche, Paket U9 Anf. 2, 3 und 6; Robin
// N073 Frage 16, U-E13; Vorgabe docs/nachweise/runde13/r13-u9a/VORGABE.md §1). Anlauf: das Board ab 768 px, Maus 1440 × 900 und
// iPad 820 × 1180 (Touch). Szene: die erste Spalte des Boards wird „Wochentage“ Mo–So; in KW 41 steht nur am Mittwoch ein
// Kasterl, die übrigen Kasterl der Zelle stehen ohne Datum in „Allgemein“.
// - In Ruhe: jedes leere Fach ist eine 20-px-Zeile mit waagrechtem Namen, ein Fach mit Kasterl ist höher und trägt den Namen
//   gedreht; in jeder Woche.
// - Ziehen: ein Kasterl der zweiten Spalte erst senkrecht auf die Höhe des Samstags, dann waagrecht hinein – der Samstag ist das
//   Ziel und bleibt, wo er stand (das Ziel flieht nicht); die leeren Fächer darüber und, seit r13-k2 (K-E2, AS-32 (b) Robin N094:
//   „leere Fächer zwischen Zeiger und Ziel gehen nicht auf, bevor der Zeiger sie erreicht“), auch die darunter bleiben schmal –
//   vorher gingen die darunter auf volle Ablagehöhe (26 Maus, 40 Touch), und ein Ziel weiter unten rückte weg (R13-U9-B4); alle
//   Zellen außer der Zielzelle bleiben schmal; keine Zeile wird kürzer. Das Heben aus einer anderen Spalte öffnet hier nichts.
// - Ablegen: das Kasterl landet im Samstag (Datum Sa 10. Okt), das Fach trägt danach seinen Namen gedreht, die übrigen leeren
//   Fächer sind wieder schmal.
// - Render-Probe: über leere Fächer ziehen rendert nichts (kein React-Render je Frame); der Drop rendert das Board (Gegenfall).
// - Tastatur (Anf. 3): Leertaste hebt das Kasterl im Mittwoch, ↓ bringt es ins leere „Do“ (das Fach geht auf, der Name dreht sich,
//   der Mittwoch wird schmal), noch ein ↓ ins „Fr“, Leertaste legt ab – Freitag.
// - Handy 390 × 844, Touch (Anf. 5): die Spalte „Sport“ als Wochentage Mo–So; auf der Seite der KW 41 ist jedes leere Fach eine
//   20-px-Zeile mit waagrechtem Namen, ein Fach mit Kasterl höher mit gedrehtem Namen; ein Kasterl am Griff auf ein leeres Fach
//   gezogen: nur dieses Fach geht auf, die übrigen bleiben schmal, der Scrollstand bleibt (± 1 px); losgelassen landet es dort
//   (Datum des Tags).

import type { CDPSession, Page } from '@playwright/test';

import { boxOf, centerOf, expect, gotoReady, holdUntilLifted, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W40 = '2026-W40';
const W41 = '2026-W41'; // Mo 5 … So 11 Oct 2026, today Fr 9
const W42 = '2026-W42';
const WEDNESDAY = '2026-10-07';
const SATURDAY = 5; // index of „Sa“ among Mo–So
const SATURDAY_DATE = '2026-10-10';
const FRIDAY = '2026-10-09';
const NARROW = 20;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

async function readStore<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction(name, 'readonly').objectStore(name).getAll();
          all.onsuccess = () => {
            resolve(all.result as T[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
    store,
  );
}

async function putRecords(page: Page, store: string, records: object[]): Promise<void> {
  await page.evaluate(
    ({ name, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const r of rows) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: records },
  );
}

interface StoredItem {
  id: string;
  columnId: string;
  week: string;
  date?: string;
  timeRangeId?: string;
  start?: string;
  end?: string;
  slotId?: string;
}

/**
 * The scene: the board's first column as „Wochentage“ Mo–So; in KW 41 one card on Wednesday, the others of that cell without a
 * date („Allgemein“). Returns the first and the second column's ids.
 */
async function scene(page: Page): Promise<{ col: string; source: string }> {
  await gotoReady(page, '/');
  const heads = await page.locator(`${SCENE} [data-colhead]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-colhead') ?? ''));
  expect(heads.length).toBeGreaterThanOrEqual(2);
  const [col, source] = heads;
  const stored = (await readStore<{ id: string }>(page, 'columns')).find((c) => c.id === col)!;
  const slots = [1, 2, 3, 4, 5, 6, 7].map((wd) => ({ id: `wd-${wd}`, label: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'][wd - 1], weekday: wd }));
  const items = (await readStore<StoredItem>(page, 'items')).filter((i) => i.columnId === col && i.week === W41);
  expect(items.length).toBeGreaterThanOrEqual(2);
  const changed = items.map((it, k) => {
    const rest = { ...it };
    delete rest.date;
    delete rest.timeRangeId;
    delete rest.start;
    delete rest.end;
    delete rest.slotId;
    return k === 0 ? { ...rest, date: WEDNESDAY } : rest;
  });
  await putRecords(page, 'columns', [{ ...stored, slots, slotMode: 'weekdays' }]);
  await putRecords(page, 'items', changed);
  await gotoReady(page, '/');
  return { col, source };
}

interface Frame {
  label: string;
  box: Box;
  /** The frame holds a card. */
  filled: boolean;
  /** Its name stands on its side (the text box is taller than wide). */
  turned: boolean;
  /** Its edge shows the drag's target (accent). */
  target: boolean;
}

async function frames(page: Page, week: string, col: string): Promise<Frame[]> {
  return page.evaluate(
    ({ scene, week, col }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      if (!row) return [];
      const cards = [...row.querySelectorAll('[data-itemid][data-inline="1"]')].map((c) => c.getBoundingClientRect());
      return [...row.querySelectorAll<HTMLElement>(`[data-slotframe^="${week}/${col}/"]`)].map((el) => {
        const r = el.getBoundingClientRect();
        const name = el.firstElementChild?.getBoundingClientRect();
        const filled = cards.some((c) => c.left >= r.left - 1 && c.right <= r.right + 1 && c.top >= r.top - 1 && c.bottom <= r.bottom + 1);
        return {
          label: (el.textContent ?? '').trim(),
          box: { x: r.left, y: r.top, w: r.width, h: r.height },
          filled,
          turned: !!name && name.height > name.width + 2,
          target: !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(getComputedStyle(el).borderTopColor),
        };
      });
    },
    { scene: SCENE, week, col },
  );
}

/** Scrolls the board so that the row's top stands at `top` px. */
async function scrollRowTo(page: Page, week: string, top: number): Promise<void> {
  await page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel)!;
      let n = el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      n!.scrollTop += el.getBoundingClientRect().top - y;
    },
    { sel: `${SCENE} [data-boardweek="${week}"]`, y: top },
  );
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
}

async function rowHeights(page: Page): Promise<Record<string, number>> {
  return page.evaluate((scene) => Object.fromEntries([...document.querySelectorAll(`${scene} [data-boardweek]`)].map((r) => [r.getAttribute('data-boardweek'), r.getBoundingClientRect().height])), SCENE);
}

/** A card of the source column's KW-41 cell, in view, and the press point in its left quarter (as r12-fs-ziehen). */
async function sourceCard(page: Page, source: string): Promise<{ id: string; grip: Point }> {
  const head = await boxOf(page.locator(`${SCENE} [data-colhead="${source}"]`));
  const found = await page.evaluate(
    ({ scene, week, x0, x1 }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
      for (const el of row?.querySelectorAll('[data-itemid][data-inline="1"]') ?? []) {
        const r = el.getBoundingClientRect();
        if (r.left + r.width / 2 < x0 || r.left > x1 || r.top < 160 || r.bottom > innerHeight - 140) continue;
        return { id: el.getAttribute('data-itemid') ?? '', grip: { x: r.left + r.width * 0.25, y: r.top + r.height / 2 } };
      }
      return null;
    },
    { scene: SCENE, week: W41, x0: head.x, x1: head.x + head.width },
  );
  expect(found, 'a card of the second column in view').not.toBeNull();
  return found!;
}

interface Hand {
  down(p: Point): Promise<void>;
  move(from: Point, to: Point, steps: number): Promise<Point>;
  up(): Promise<void>;
}

function mouseHand(page: Page): Hand {
  return {
    async down(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(p.x, p.y + i);
        await page.waitForTimeout(16);
      }
    },
    async move(from, to, steps) {
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
        await page.waitForTimeout(16);
      }
      return to;
    },
    async up() {
      await page.mouse.up();
    },
  };
}

function touchHand(page: Page, cdp: CDPSession): Hand {
  return {
    async down(p) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await page.waitForTimeout(450);
    },
    async move(from, to, steps) {
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
        await page.waitForTimeout(16);
      }
      return to;
    },
    async up() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
}

/** At rest: every empty frame a 20-px row with its name across, every filled one taller with its name on its side. */
async function expectRest(page: Page, col: string, weeks: readonly string[]): Promise<void> {
  for (const week of weeks) {
    const list = await frames(page, week, col);
    expect(list, `${week}: seven compartments`).toHaveLength(7);
    for (const f of list) {
      if (f.filled) {
        expect(f.box.h, `${week} ${f.label}: with a card`).toBeGreaterThan(NARROW + 10);
        expect(f.turned, `${week} ${f.label}: its name on its side`).toBe(true);
      } else {
        expect(f.box.h, `${week} ${f.label}: a narrow row`).toBeCloseTo(NARROW, 0);
        expect(f.turned, `${week} ${f.label}: its name across`).toBe(false);
      }
    }
  }
}

/**
 * Lift a card of the second column, straight to the height of Saturday in KW 41 inside its own column, then level into the first
 * column's Saturday. Checks while held, then releases there. Returns the card's id.
 */
async function levelIntoSaturday(page: Page, hand: Hand, touch: boolean): Promise<string> {
  const { col, source } = await scene(page);
  await scrollRowTo(page, W41, 260);
  await expectRest(page, col, [W40, W41, W42]);
  const rest = await frames(page, W41, col);
  expect(rest.map((f) => f.filled)).toEqual([false, false, true, false, false, false, false]);
  const sat = rest[SATURDAY].box;
  const heightsAtRest = await rowHeights(page);
  const card = await sourceCard(page, source);
  await hand.down(card.grip);
  await page.waitForTimeout(300);
  // the lift (in another column) opens nothing here – every frame of the cell as at rest
  const lifted = await frames(page, W41, col);
  for (let k = 0; k < lifted.length; k++) expect(Math.abs(lifted[k].box.h - rest[k].box.h), `${lifted[k].label}: as at rest after the lift`).toBeLessThanOrEqual(0.5);
  const level = { x: card.grip.x, y: sat.y + sat.h / 2 };
  const at = await hand.move(card.grip, level, 20);
  await hand.move(at, { x: sat.x + sat.w / 2, y: level.y }, 30);
  await page.waitForTimeout(600);
  const open = touch ? 40 : 26;
  const now = await frames(page, W41, col);
  // the target: Saturday – it stays where it stood (nothing above it grew) and shows the drag's mark alone
  expect(now.map((f) => f.target), 'only Saturday is the target').toEqual(now.map((_, k) => k === SATURDAY));
  expect(Math.abs(now[SATURDAY].box.y - sat.y), 'Saturday keeps its top').toBeLessThanOrEqual(1);
  // above it the empty compartments stay narrow, and below it too (r13-k2, K-E2: none opens before the pointer reaches it)
  for (const k of [0, 1, 3, 4]) expect(now[k].box.h, `${now[k].label} above the target: narrow`).toBeCloseTo(NARROW, 0);
  expect(now[6].box.h, 'Sunday below the target: narrow (K-E2)').toBeCloseTo(NARROW, 0);
  expect(now[SATURDAY].box.h, 'Saturday holds the gap of the card').toBeGreaterThan(open);
  // every other cell stays narrow – the weeks around, the source cell's neighbour column has no compartments
  for (const week of [W40, W42]) for (const f of await frames(page, week, col)) if (!f.filled) expect(f.box.h, `${week} ${f.label}: narrow`).toBeCloseTo(NARROW, 0);
  // no row got shorter than at rest
  const held = await rowHeights(page);
  for (const week of [W40, W41, W42]) expect(held[week], `${week} not shorter`).toBeGreaterThanOrEqual(heightsAtRest[week] - 0.5);
  await hand.up();
  await page.waitForTimeout(900);
  return card.id;
}

async function expectLanded(page: Page, id: string): Promise<void> {
  const item = (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);
  expect(item?.date, 'landed on Saturday').toBe(SATURDAY_DATE);
  const col = (await page.locator(`${SCENE} [data-colhead]`).first().getAttribute('data-colhead')) ?? '';
  expect(item?.columnId).toBe(col);
  const after = await frames(page, W41, col);
  expect(after[SATURDAY].filled, 'the card stands in Saturday').toBe(true);
  expect(after[SATURDAY].turned, 'Saturday turns its name on its side').toBe(true);
  for (const f of after) if (!f.filled) expect(f.box.h, `${f.label} narrow again`).toBeCloseTo(NARROW, 0);
}

test.describe('r13-u9 · leere Fächer schmal, nur die Zielzelle geht auf (Maus 1440)', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('in Ruhe schmal mit Namen; beim Ziehen geht nur das Fach unter dem Zeiger auf, das Ziel flieht nicht; Ablegen ins leere Fach', async ({ page }) => {
    const id = await levelIntoSaturday(page, mouseHand(page), false);
    await expectLanded(page, id);
  });

  test('Render-Probe: über leere Fächer ziehen rendert nichts; der Drop rendert das Board (Gegenfall)', async ({ page }) => {
    const names = ['Board', 'WeekRowImpl', 'CardImpl', 'CellBackgroundImpl', 'AddFieldImpl', 'SlotFrameImpl', 'FreeBandImpl', 'DragLayer'];
    await installRenderCounter(page, names);
    const { col, source } = await scene(page);
    // the board mounts the rows in view ± 1 (Board renders when that window changes, at a target change, never per frame): the next
    // week's top stands 200 px below the window, so the opening cell (the row grows, the rows below move down) changes no window,
    // and the compartments stand clear of the auto-scroll bands
    await scrollRowTo(page, W41, 260);
    const r41 = await boxOf(page.locator(`${SCENE} [data-boardweek="${W41}"]`));
    const sunday = (await frames(page, W41, col))[6].box;
    const vh = page.viewportSize()!.height;
    const top = Math.max(260, vh + 200 - r41.height);
    expect(top + (sunday.y + sunday.h - r41.y), 'Sunday in view, clear of the bottom band').toBeLessThanOrEqual(vh - 140);
    await scrollRowTo(page, W41, top);
    const rest = await frames(page, W41, col);
    const card = await sourceCard(page, source);
    const hand = mouseHand(page);
    await hand.down(card.grip);
    // the lift renders once (ghost, source row, placeholder) – count from here on
    await page.waitForTimeout(500);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    const sat = rest[SATURDAY].box;
    const mo = rest[0].box;
    // level into Saturday, up through the narrow rows to Monday (each opens as the pointer reaches it), down again to Sunday
    let at = await hand.move(card.grip, { x: card.grip.x, y: sat.y + sat.h / 2 }, 20);
    at = await hand.move(at, center(sat), 30);
    at = await hand.move(at, { x: at.x, y: mo.y + mo.h / 2 }, 30);
    await page.waitForTimeout(300);
    const now = await frames(page, W41, col);
    expect(now[0].target, 'Monday is the target').toBe(true);
    const sun = now[6].box;
    await hand.move(at, { x: at.x, y: sun.y + sun.h / 2 }, 40);
    await page.waitForTimeout(300);
    const counts = await readRenderCount(page);
    expect(counts, `renders while dragging ${JSON.stringify(counts)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    await hand.up();
    await expect.poll(async () => (await readRenderCount(page)).Board, 'the drop renders the board').toBeGreaterThan(0);
  });

  test('Tastatur: Leertaste hebt, ↓ wandert in leere Fächer – das Fach mit dem Kasterl geht auf, das verlassene wird schmal; Leertaste legt ab', async ({ page }) => {
    const { col } = await scene(page);
    await scrollRowTo(page, W41, 260);
    const wed = (await readStore<StoredItem>(page, 'items')).find((i) => i.columnId === col && i.week === W41 && i.date === WEDNESDAY)!;
    expect(wed, 'the card on Wednesday').toBeTruthy();
    await page.locator(`${SCENE} [data-itemid="${wed.id}"][data-inline="1"]`).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500);
    let now = await frames(page, W41, col);
    expect(now[3].filled && now[3].turned, '„Do“ holds the card, its name on its side').toBe(true);
    expect(now[3].box.h, '„Do“ opened').toBeGreaterThan(NARROW + 10);
    expect(now[2].box.h, '„Mi“ left: a narrow row').toBeCloseTo(NARROW, 0);
    expect(now[2].turned, '„Mi“: its name across').toBe(false);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(500);
    now = await frames(page, W41, col);
    expect(now[4].filled, '„Fr“ holds the card').toBe(true);
    expect(now[3].box.h, '„Do“ narrow again').toBeCloseTo(NARROW, 0);
    await page.keyboard.press('Space');
    await expect.poll(async () => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === wed.id)?.date).toBe(FRIDAY);
    await page.waitForTimeout(500);
    for (const f of await frames(page, W41, col)) if (!f.filled) expect(f.box.h, `${f.label} narrow`).toBeCloseTo(NARROW, 0);
  });
});

test.describe('r13-u9 · leere Fächer schmal, nur die Zielzelle geht auf (iPad 820, Touch)', { tag: ['@ipad', '@board', '@faecher'] }, () => {
  test('in Ruhe schmal mit Namen; beim Ziehen (Finger) geht nur das Fach unter dem Finger auf, das Ziel flieht nicht; Ablegen ins leere Fach', async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const id = await levelIntoSaturday(page, touchHand(page, cdp), true);
    await expectLanded(page, id);
  });
});

// --- Handy (Anf. 5) -----------------------------------------------------------------------------------------------------

/** Where a finger holds a phone card: its title in the card's body (r14-ks, E22, L-78: no grip any more – before the 44-px grip). */
const GRIP = '[role="button"] [data-cardtitle]';

interface PhoneFrame {
  label: string;
  box: Box;
  filled: boolean;
  turned: boolean;
}

/** The compartments of „Sport“ on the phone page of KW 41: box, a card inside, the name's face. */
async function phoneFrames(page: Page, col: string): Promise<PhoneFrame[]> {
  return page.evaluate(
    ({ scene, week, col }) => {
      const pageEl = document.querySelector(`${scene} [data-mpage="${week}"]`);
      if (!pageEl) return [];
      const cards = [...pageEl.querySelectorAll('[role="button"][aria-label]')].map((c) => c.getBoundingClientRect()).filter((r) => r.height > 30);
      return [...pageEl.querySelectorAll<HTMLElement>(`[data-mslotframe^="${week}/${col}/"]`)].map((el) => {
        const r = el.getBoundingClientRect();
        const name = el.firstElementChild?.getBoundingClientRect();
        const filled = cards.some((c) => c.left >= r.left - 1 && c.right <= r.right + 1 && c.top >= r.top - 1 && c.bottom <= r.bottom + 1);
        return { label: (el.textContent ?? '').trim(), box: { x: r.left, y: r.top, w: r.width, h: r.height }, filled, turned: !!name && name.height > name.width + 2 };
      });
    },
    { scene: SCENE, week: W41, col },
  );
}

/** The active phone page's scroll area: its scrollTop, or scroll so that `selector` stands at `top`. */
async function phoneScroll(page: Page, selector: string, top?: number): Promise<number> {
  return page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel);
      if (!el) throw new Error(sel);
      let n = el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      if (!n) throw new Error('no scroll area');
      if (y !== undefined) n.scrollTop += el.getBoundingClientRect().top - y;
      return n.scrollTop;
    },
    { sel: selector, y: top },
  );
}

test.describe('r13-u9 · Handy 390, Touch: leere Fächer schmal, nur der Abschnitt unter dem Finger geht auf', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  test('in Ruhe schmale Zeilen mit Namen; ein Kasterl gehalten auf ein leeres Fach: nur dieses geht auf, der Scrollstand bleibt; Ablegen ins leere Fach', async ({ page }) => {
    await gotoReady(page, '/settings');
    // r13-fk1 (FK1-E5): the phone's trigger „Fächer“ and its sheet
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    await page.getByRole('radio', { name: 'Wochentage' }).tap();
    await page.getByRole('button', { name: 'Vorlage Mo–So' }).tap();
    await expect(page.getByRole('alert')).toContainText('Fächer Mo–So');
    await gotoReady(page, '/');
    const frameSel = `${SCENE} [data-mpage="${W41}"] [data-mslotframe^="${W41}/"]`;
    const col = ((await page.locator(frameSel).first().getAttribute('data-mslotframe')) ?? '').split('/')[1];
    await phoneScroll(page, frameSel, 300);
    await page.waitForTimeout(400);
    // at rest: every empty compartment a 20-px row with its name across, every filled one taller with its name on its side
    const rest = await phoneFrames(page, col);
    expect(rest, 'seven compartments').toHaveLength(7);
    for (const f of rest) {
      if (f.filled) {
        expect(f.box.h, `${f.label}: with a card`).toBeGreaterThan(NARROW + 10);
        expect(f.turned, `${f.label}: its name on its side`).toBe(true);
      } else {
        expect(f.box.h, `${f.label}: a narrow row`).toBeCloseTo(NARROW, 0);
        expect(f.turned, `${f.label}: its name across`).toBe(false);
      }
    }
    const targetK = rest.findIndex((f, k) => !f.filled && k > 0);
    expect(targetK, 'an empty compartment').toBeGreaterThan(0);
    const days = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11'];
    // a card of another column above or below „Sport“ with its grip in view – at the touch the database tells which one moved
    const pick = await page.evaluate(
      ({ scene, week, grip, frames }) => {
        const fs = [...document.querySelectorAll(frames)].map((f) => f.getBoundingClientRect());
        const top = Math.min(...fs.map((r) => r.top));
        const bottom = Math.max(...fs.map((r) => r.bottom));
        for (const g of document.querySelectorAll(`${scene} [data-mpage="${week}"] ${grip}`)) {
          const r = g.getBoundingClientRect();
          // the whole card clear of the head, the bar and the auto-scroll bands (r14-ks: held at its title, the card reaches lower)
          const c = g.closest('[role="button"]')?.getBoundingClientRect() ?? r;
          if (!(r.width > 0 && c.left >= 0 && c.right <= innerWidth && c.top > 130 && c.bottom < innerHeight - 120)) continue;
          if (c.bottom > top - 10 && c.top < bottom + 10) continue;
          return { x: r.left + 10, y: r.top + r.height / 2 };
        }
        return null;
      },
      { scene: SCENE, week: W41, grip: GRIP, frames: frameSel },
    );
    expect(pick, 'a card with its grip in view outside „Sport“').not.toBeNull();
    const before = new Map((await allItemsOf(page)).map((i) => [i.id, i.columnId]));
    const scrollBefore = await phoneScroll(page, frameSel);
    const cdp = await page.context().newCDPSession(page);
    try {
      const move = async (a: Point, b: Point, steps: number) => {
        for (let i = 1; i <= steps; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps, id: 1 }] });
          await page.waitForTimeout(16);
        }
      };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pick!.x, y: pick!.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      const first = await centerOf(page.locator(frameSel).nth(targetK));
      await move(pick!, first, 30);
      await page.waitForTimeout(400);
      // the source has closed meanwhile – on to where the narrow row stands now
      const second = await centerOf(page.locator(frameSel).nth(targetK));
      await move(first, second, 10);
      await page.waitForTimeout(500);
      const held = await phoneFrames(page, col);
      expect(held[targetK].box.h, `${held[targetK].label}: opened under the finger`).toBeGreaterThan(NARROW + 20);
      expect(held[targetK].turned, `${held[targetK].label}: its name on its side while the gap is in it`).toBe(true);
      for (let k = 0; k < held.length; k++) if (k !== targetK && !rest[k].filled) expect(held[k].box.h, `${held[k].label}: stays narrow`).toBeCloseTo(NARROW, 0);
      expect(Math.abs((await phoneScroll(page, frameSel)) - scrollBefore), 'the list does not jump (scroll position ± 1 px)').toBeLessThanOrEqual(1);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => (await allItemsOf(page)).filter((i) => i.columnId === col && before.get(i.id) !== col).length).toBe(1);
    const moved = (await allItemsOf(page)).find((i) => i.columnId === col && before.get(i.id) !== col)!;
    expect(moved.date, 'landed on the day of the compartment').toBe(days[targetK]);
    await page.waitForTimeout(600);
    const after = await phoneFrames(page, col);
    expect(after[targetK].filled && after[targetK].turned, 'the card stands in it, its name on its side').toBe(true);
    for (const f of after) if (!f.filled) expect(f.box.h, `${f.label}: narrow again`).toBeCloseTo(NARROW, 0);
  });
});

async function allItemsOf(page: Page): Promise<StoredItem[]> {
  return readStore<StoredItem>(page, 'items');
}
