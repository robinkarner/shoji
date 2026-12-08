// r12c/p16b2 (Auftrag runde12-los-c, Paket 16b Anf. 3; Robin N001 „mehrere files sogar pro aufgabe attachted … zwischen den
// aufgaben verteilt oder ausgewählt“, Konzept §15): a document chip dragged with the mouse from the details onto a card.
// Anlauf – the early review's criteria (Paket 16b „Grobe Kriterien 16b2“):
// (a) hits only on cards, never on cells – also with the board scrolled sideways (eight columns, MAX_COLUMNS: the order's „9. von
//     10 Spalten“ in its strongest possible case, as r12-p11): the accent ring stands on the card under the pointer, released on
//     a cell nothing is linked; released on a card the document hangs on both tasks (n:m), the card's paperclip counts it;
// (b) no render per frame: the chip drag's own render window (DocChipDragLayer, renderProbe) – only the pill renders, once per
//     change of the card under the pointer; the board, its rows, cells, cards, the details and the chips 0; counter case at the
//     drop: the target's card renders; the drop takes the last hit;
// (d) the other direction: while a chip is dragged no delete zone shows, CurrentWeekButton and the board's ghost stay as they
//     are, the board's drag phase stays PHASE_IDLE; Esc cancels (nothing linked, the details stay open); afterwards a board card
//     drag, a calendar gesture (Anlegen per Zug) and the phone board's drag (390 px) react as before.
// (c) – the board drag of packages 5 and 13 untouched – is r12-p05 and r12-p13, run beside this spec.
// The rest of the package (Abnahme 6b): Alt moves the document (lösen + verknüpfen, one undo entry), a card dragged with Shift
// onto another hands its documents over (Anf. 5: the target's paperclip counts them, undo; no focus ring on the source after it,
// P16B2-B6), in the calendar a chip hangs on a block and follows the tray list scrolled by the wheel (P16B2-B5), held at the
// board's lower edge the board scrolls by itself (P16B2-B2), at 1024 the ring is clipped at the details lying over the board
// (P16B2-B3).
// r12fs/fs3 (Auftrag runde12-feinschliff Paket fs3 Anf. 5–6, FS-E9, P16B2-B1, W17): the ghost is a badge right below the pointer,
// the target's title stays reachable, the pill stands below the ghost and cuts the target nowhere, the ring carries a paperclip
// badge on its top right corner (board, calendar, Shift-drop); at the window's lower and right edge the group folds. No iPad case:
// the chip drag is off at touch (Konzept §15).
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { boxOf, centerOf, currentWeekButton, expect, gotoReady, type Point, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';

// r13-kl1 (KL1-E6): the board cases of this spec use the board’s details on the right as their setting – the switch keeps
// them there (their left counterpart: leiste-seite.spec.ts)
test.beforeEach(async ({ page }) => {
  await boardPanelRight(page);
});

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
/** r13-g10: the document section stands ready (a task without documents has no chip row whose `data-docchips` told it before). */
const sectionReady = (page: Page): Locator => details(page).locator('[data-docsection="ready"]');
const docField = (page: Page): Locator => details(page).getByRole('textbox', { name: 'Dokument' });
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const chip = (page: Page, title: string): Locator => details(page).getByRole('tab', { name: `Dokument: ${title}` });
const pill = (page: Page): Locator => page.locator('[data-docpill]');

interface StoredItem {
  id: string;
  title: string;
  week: string;
  columnId: string;
  date?: string;
  doneAt?: number;
}
interface StoredLink {
  itemId: string;
  documentId: string;
}
interface StoredDoc {
  id: string;
  markdown: string;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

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
const storedLinks = (page: Page) => readStore<StoredLink>(page, 'item_documents');
const storedItems = (page: Page) => readStore<StoredItem>(page, 'items');
const linksOf = async (page: Page, documentId: string) => (await storedLinks(page)).filter((l) => l.documentId === documentId).map((l) => l.itemId).sort();

/** A task of the current week (KW 41) with a date and without a document, open. */
async function plainTask(page: Page): Promise<StoredItem> {
  const [items, links] = await Promise.all([storedItems(page), storedLinks(page)]);
  const linked = new Set(links.map((l) => l.itemId));
  const it = items.find((i) => i.week === W41 && !!i.date && !i.doneAt && !linked.has(i.id));
  expect(it, 'a seed task without documents in KW 41').toBeTruthy();
  return it!;
}

/**
 * The details of a task opened over the address; waits for the document section (after the glide; r13-g10: a task without
 * documents has no chip row).
 */
async function openDetails(page: Page, itemId: string, query = ''): Promise<void> {
  await gotoReady(page, `/?item=${itemId}${query}`);
  await expect(details(page).locator('[data-docsection="ready"]')).toBeVisible();
}

/** „Neues Dokument“ in the details (r13-g10: the symbol beside the heading), a line, Esc (saves, reading): returns the new document's id. */
async function newDocument(page: Page, text: string): Promise<string> {
  await details(page).getByRole('button', { name: 'Neues Dokument' }).click();
  await expect(docField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(details(page).locator('[data-docstate="read"]')).toHaveCount(1);
  await expect(chip(page, text)).toBeVisible();
  let id = '';
  await expect
    .poll(async () => {
      id = (await readStore<StoredDoc>(page, 'documents')).find((d) => d.markdown.includes(text))?.id ?? '';
      return id;
    })
    .not.toBe('');
  return id;
}

/**
 * Cards wholly on screen beside the details and right of the frozen KW pane, below the heads (the board's free view), by id.
 * r13-g5 (Robin N083/V408): the board's details stand on the right – the free view lies left of them.
 */
async function cardsInView(page: Page, exclude: string[] = []): Promise<{ id: string; r: Rect }[]> {
  return page.evaluate(
    ({ scene, skip }) => {
      const panel = document.querySelector(`${scene} [data-panel="details"]`)?.getBoundingClientRect();
      const left = 100;
      const right = (panel ? panel.left : innerWidth) - 24;
      return [...document.querySelectorAll(`${scene} [data-boardweek] [data-itemid][data-inline="1"]`)]
        .map((e) => ({ id: e.getAttribute('data-itemid')!, b: e.getBoundingClientRect() }))
        .filter(({ id, b }) => !skip.includes(id) && b.width > 0 && b.left > left && b.right < right && b.top > 150 && b.bottom < innerHeight - 40)
        .map(({ id, b }) => ({ id, r: { x: b.left, y: b.top, w: b.width, h: b.height } }));
    },
    { scene: SCENE, skip: exclude },
  );
}

/**
 * Cards in view of open tasks with a date and without a document: their meta line stands already, so the first document only adds
 * the paperclip to it – the drop renders that card alone (16b1, P16B1-B1; an undated card would gain its meta line and grow).
 */
async function datedCardsInView(page: Page, exclude: string[] = []): Promise<{ id: string; r: Rect }[]> {
  const [items, links] = await Promise.all([storedItems(page), storedLinks(page)]);
  const linked = new Set(links.map((l) => l.itemId));
  const dated = new Set(items.filter((i) => !!i.date && !i.doneAt && !linked.has(i.id)).map((i) => i.id));
  return (await cardsInView(page, exclude)).filter((c) => dated.has(c.id));
}

const mid = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** Moves the pressed mouse in `steps` events, one per frame. */
async function glide(page: Page, from: Point, to: Point, steps = 12): Promise<Point> {
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await page.waitForTimeout(16);
  }
  return to;
}

/** Presses a chip and lifts it (past the 4-px threshold): the ghost stands. Returns where the pointer is. */
async function liftChip(page: Page, title: string): Promise<Point> {
  const at = await centerOf(chip(page, title));
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  const lifted = await glide(page, at, { x: at.x + 12, y: at.y + 10 }, 4);
  await expect(page.locator('[data-docghost]')).toHaveCount(1);
  return lifted;
}

interface DragRecord {
  outcome: 'linked' | 'moved' | 'refused' | 'returned' | 'cancelled';
  target: string;
  drag: Record<string, number> | null;
  drop: Record<string, number> | null;
  boardPhaseSeen: number;
  targetChanges: number;
  edgeScrolled: number;
}
const recordCount = (page: Page) => page.evaluate(() => (window as unknown as { __appDocChipDrag?: { count: number } }).__appDocChipDrag?.count ?? 0);

/** Releases the mouse and waits for the drag's record (written when the ghost is gone and the drop committed). */
async function release(page: Page): Promise<DragRecord> {
  const before = await recordCount(page);
  await page.mouse.up();
  await expect.poll(() => recordCount(page)).toBeGreaterThan(before);
  await expect(page.locator('[data-docghost]')).toHaveCount(0);
  return page.evaluate(() => (window as unknown as { __appDocChipDrag: { last: DragRecord } }).__appDocChipDrag.last);
}

/** The accent ring: its opacity and rectangle on screen. */
async function ring(page: Page): Promise<{ opacity: number; r: Rect } | null> {
  return page.evaluate(() => {
    const el = document.querySelector('[data-docring]');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { opacity: Number(getComputedStyle(el).opacity), r: { x: b.left, y: b.top, w: b.width, h: b.height } };
  });
}

/** The ring stands round the card (3 px outside it). */
async function expectRingOn(page: Page, cardRect: Rect): Promise<void> {
  await expect.poll(async () => (await ring(page))?.opacity ?? 0, 'the accent ring shows').toBe(1);
  const r = (await ring(page))!.r;
  expect(Math.abs(r.x - (cardRect.x - 3)), `ring x ${r.x} vs card ${cardRect.x}`).toBeLessThanOrEqual(1);
  expect(Math.abs(r.y - (cardRect.y - 3))).toBeLessThanOrEqual(1);
  expect(Math.abs(r.w - (cardRect.w + 6))).toBeLessThanOrEqual(1);
  expect(Math.abs(r.h - (cardRect.h + 6))).toBeLessThanOrEqual(1);
}

async function expectNoRing(page: Page): Promise<void> {
  await expect.poll(async () => (await ring(page))?.opacity ?? 0, 'no ring').toBe(0);
  await expect(pill(page)).toHaveCount(0);
}

/** A point in a cell that is no card: the „+ Element“ field at the foot of the cell of `cardId` (a delete zone during a card drag). */
async function cellFoot(page: Page, cardId: string): Promise<Point> {
  return page.evaluate(
    ({ scene, id }) => {
      const el = document.querySelector(`${scene} [data-itemid="${id}"][data-inline="1"]`)!;
      const b = el.getBoundingClientRect();
      const week = el.closest('[data-boardweek]')!;
      const zones = [...week.querySelectorAll('[data-deletezone]')].map((z) => z.getBoundingClientRect());
      const z = zones.find((r) => b.left >= r.left - 12 && b.left <= r.right)!;
      return { x: z.left + z.width / 2, y: z.top + z.height / 2 };
    },
    { scene: SCENE, id: cardId },
  );
}

/** The board's scroll area (the scrolling ancestor of its lanes) – its offsets. */
async function scrollArea(page: Page): Promise<{ left: number; top: number; maxLeft: number }> {
  return page.evaluate((scene) => {
    let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    return { left: n!.scrollLeft, top: n!.scrollTop, maxLeft: n!.scrollWidth - n!.clientWidth };
  }, SCENE);
}

async function scrollSideways(page: Page, left: number): Promise<void> {
  await page.evaluate(
    ({ scene, l }) => {
      let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      n!.scroll({ left: l, behavior: 'auto' });
    },
    { scene: SCENE, l: left },
  );
  await expect.poll(async () => Math.round((await scrollArea(page)).left)).toBe(Math.round(left));
  await page.waitForTimeout(150);
}

test.describe('r12c/p16b2: Dokument-Chip auf ein Kasterl ziehen (1440, Maus)', { tag: ['@desktop', '@dokument', '@board'] }, () => {
  test('(a) Treffer nur auf Kasterl: Ring auf dem Kasterl, keiner über Zelle, KW-Spalte oder Kopf; auf der Zelle losgelassen hängt nichts an, auf dem Kasterl an beiden (n:m)', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    const docId = await newDocument(page, 'Packliste Herbst');
    const [b] = await cardsInView(page, [a.id]);
    expect(b, 'a card in view beside the details').toBeTruthy();

    // over a cell (the „+ Element“ field at its foot), the frozen KW column, the head strip: no ring, no pill
    let at = await liftChip(page, 'Packliste Herbst');
    const foot = await cellFoot(page, b.id);
    at = await glide(page, at, foot);
    await expectNoRing(page);
    const board = await boxOf(page.locator(`${SCENE} [data-boardlane]`).first());
    at = await glide(page, at, { x: (await boxOf(details(page))).x + (await boxOf(details(page))).width + 30, y: foot.y });
    await expectNoRing(page);
    at = await glide(page, at, { x: mid(b.r).x, y: board.y - 14 });
    await expectNoRing(page);
    // released over the cell: nothing linked, the ghost flies home
    at = await glide(page, at, foot);
    const back = await release(page);
    expect(back.outcome).toBe('returned');
    expect(back.target).toBe('');
    expect(await linksOf(page, docId)).toEqual([a.id]);

    // onto the card: ring round it, pill with its title; released, the document hangs on both tasks (no copy)
    const items = await storedItems(page);
    const bTitle = items.find((i) => i.id === b.id)!.title;
    at = await liftChip(page, 'Packliste Herbst');
    at = await glide(page, at, mid(b.r), 16);
    await expectRingOn(page, b.r);
    await expect(pill(page)).toHaveText(`An „${bTitle.length > 40 ? `${Array.from(bTitle).slice(0, 39).join('')}…` : bTitle}“ anhängen`);
    // the evidence picture for the proof (only when asked for: APP_SHOTS=<folder>)
    if (process.env.APP_SHOTS) {
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${process.env.APP_SHOTS}/ziehen-nachher.png`, clip: { x: Math.max(0, b.r.x - 140), y: Math.max(0, b.r.y - 90), width: 480, height: b.r.h + 150 } });
    }
    const done = await release(page);
    expect(done.outcome).toBe('linked');
    expect(done.target).toBe(b.id);
    await expect.poll(() => linksOf(page, docId)).toEqual([a.id, b.id].sort());
    expect((await readStore<StoredDoc>(page, 'documents')).filter((d) => d.markdown.includes('Packliste Herbst'))).toHaveLength(1);
    await expect(card(page, b.id).locator('[data-docclip="1"]')).toBeVisible();
    await expect(card(page, a.id).locator('[data-docclip="1"]')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('Dokument angehängt');

    // a card that carries it already takes nothing: no ring, the pill says so; released there nothing changes
    at = await liftChip(page, 'Packliste Herbst');
    await glide(page, at, mid((await cardsInView(page)).find((c) => c.id === b.id)!.r), 16);
    await expect(pill(page)).toHaveText(/^Hängt schon an „/);
    expect((await ring(page))?.opacity ?? 0).toBe(0);
    const again = await release(page);
    expect(again.outcome).toBe('returned');
    expect(await linksOf(page, docId)).toEqual([a.id, b.id].sort());
  });

  test('(a) seitwärts gescrollt: acht Spalten, Details offen, ans Ende gescrollt – der Chip trifft ein Kasterl der achten Spalte', async ({ page }) => {
    await gotoReady(page, '/?seed=42&cols=8&perCell=3');
    // the details beside the board (in-flow at 1440): a click on a card, Esc ends the title edit it opened
    const first = (await cardsInView(page))[0];
    await page.mouse.click(first.r.x + 30, first.r.y + 12);
    await expect(page).toHaveURL(new RegExp(`item=${first.id}`));
    await page.keyboard.press('Escape');
    await expect(sectionReady(page)).toBeVisible();
    const docId = await newDocument(page, 'Seitwärts-Notiz');
    const area = await scrollArea(page);
    expect(area.maxLeft, 'the board scrolls sideways').toBeGreaterThan(100);
    await scrollSideways(page, area.maxLeft);
    // a card of the eighth column, wholly in view
    const target = await page.evaluate((scene) => {
      const head = document.querySelector(`${scene} [data-colhead="col-8"]`)!.getBoundingClientRect();
      const cs = [...document.querySelectorAll(`${scene} [data-boardweek] [data-itemid][data-inline="1"]`)]
        .map((e) => ({ id: e.getAttribute('data-itemid')!, b: e.getBoundingClientRect() }))
        .filter(({ b }) => Math.abs(b.left - head.left) < 24 && b.top > 150 && b.bottom < innerHeight - 40 && b.right <= innerWidth - 16);
      cs.sort((p, q) => p.b.top - q.b.top);
      const k = cs[0];
      return k ? { id: k.id, r: { x: k.b.left, y: k.b.top, w: k.b.width, h: k.b.height } } : null;
    }, SCENE);
    expect(target, 'a card of the eighth column in view').not.toBeNull();
    const at = await liftChip(page, 'Seitwärts-Notiz');
    await glide(page, at, mid(target!.r), 20);
    await expectRingOn(page, target!.r);
    const rec = await release(page);
    expect(rec.target).toBe(target!.id);
    expect(rec.outcome).toBe('linked');
    await expect.poll(() => linksOf(page, docId)).toEqual([first.id, target!.id].sort());
    expect((await scrollArea(page)).left, 'the board kept its sideways offset').toBe(area.maxLeft);
  });
});

test.describe('r12c/p16b2: Details als Overlay (1024, Maus)', { tag: ['@tablet', '@dokument', '@board'] }, () => {
  test('(a) über der Leiste trifft der Chip kein Kasterl darunter; daneben hängt er an', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    const docId = await newDocument(page, 'Overlay-Blatt');
    const panel = await boxOf(details(page));
    // a card of the board lying under the details (r13-g5: on the right – its right part under the overlay's left edge)
    const hidden = await page.evaluate(
      ({ scene, left }) =>
        [...document.querySelectorAll(`${scene} [data-boardweek] [data-itemid][data-inline="1"]`)]
          .map((e) => e.getBoundingClientRect())
          .find((b) => b.width > 0 && b.right - 30 > left && b.right <= innerWidth && b.top > 200 && b.bottom < innerHeight - 60) ?? null,
      { scene: SCENE, left: panel.x },
    );
    expect(hidden, 'a card under the details').not.toBeNull();
    const [b] = await cardsInView(page, [a.id]);
    expect(b, 'a card beside the details').toBeTruthy();
    let at = await liftChip(page, 'Overlay-Blatt');
    at = await glide(page, at, { x: hidden!.right - 20, y: hidden!.top + hidden!.height / 2 });
    await expectNoRing(page);
    await glide(page, at, mid(b.r), 16);
    await expectRingOn(page, b.r);
    // P16B2-B3: the ring's clip ends at the details lying over the board – a card half under them is never outlined over them
    // (r13-g5: the details on the right, the clip ends at their left edge)
    const clipRight = await page.evaluate(() => document.querySelector('[data-docring]')!.parentElement!.getBoundingClientRect().right);
    expect(clipRight, 'the ring is clipped at the details’ left edge').toBeLessThanOrEqual(panel.x + 1);
    const rec = await release(page);
    expect(rec.target).toBe(b.id);
    await expect.poll(() => linksOf(page, docId)).toEqual([a.id, b.id].sort());
  });
});

// ── The rest of the package: Alt moves, the Shift-drop of a card (Anf. 5), the calendar, edge scrolling (P16B2-B2) ──

const toast = (page: Page): Locator => page.getByRole('alert');

/** The mark of a Shift-drop: its ring's opacity and rectangle. */
async function takeRing(page: Page): Promise<{ opacity: number; r: Rect } | null> {
  return page.evaluate(() => {
    const el = document.querySelector('[data-docring="take"]');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { opacity: Number(getComputedStyle(el).opacity), r: { x: b.left, y: b.top, w: b.width, h: b.height } };
  });
}

/** The paperclip's number on a card (its mark carries the count; 0 = none). */
async function clipCount(page: Page, id: string): Promise<number> {
  const clip = card(page, id).locator('[data-docclip]');
  if ((await clip.count()) === 0) return 0;
  return Number((await clip.first().getAttribute('data-docclip')) ?? '0');
}

test.describe('r12c/p16b2: Alt verschiebt, Umschalt übernimmt, am Rand scrollt es (1440, Maus)', { tag: ['@desktop', '@dokument', '@board'] }, () => {
  test('(Anf. 3) Alt verschiebt: Pille „Nach … verschieben“, das Dokument hängt danach nur am Ziel; Strg+Z hängt es zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    const docId = await newDocument(page, 'Umzugsliste');
    const [b] = await datedCardsInView(page, [a.id]);
    expect(b, 'a card in view beside the details').toBeTruthy();
    const bTitle = (await storedItems(page)).find((i) => i.id === b.id)!.title;
    const shown = bTitle.length > 40 ? `${Array.from(bTitle).slice(0, 39).join('')}…` : bTitle;

    let at = await liftChip(page, 'Umzugsliste');
    at = await glide(page, at, mid(b.r), 16);
    await expectRingOn(page, b.r);
    await expect(pill(page)).toHaveText(`An „${shown}“ anhängen`);
    // Alt held over the target: the pill says what the release does now – without a move of the mouse
    await page.keyboard.down('Alt');
    await expect(pill(page)).toHaveText(`Nach „${shown}“ verschieben`);
    await page.keyboard.up('Alt');
    await expect(pill(page)).toHaveText(`An „${shown}“ anhängen`);
    await page.keyboard.down('Alt');
    await glide(page, at, { x: mid(b.r).x + 4, y: mid(b.r).y + 1 }, 3);
    await expect(pill(page)).toHaveText(`Nach „${shown}“ verschieben`);
    // P16B2-B7: Alt let go only after the mouse – that release is still kept from the browser (alone, Windows would move the
    // focus to the browser's menu), the next Alt is not
    await page.evaluate(() => {
      const w = window as unknown as { __altUps: boolean[] };
      w.__altUps = [];
      window.addEventListener('keyup', (e) => {
        if (e.key === 'Alt') w.__altUps.push(e.defaultPrevented);
      });
    });
    const rec = await release(page);
    await page.keyboard.up('Alt');
    await page.keyboard.press('Alt');
    expect(await page.evaluate(() => (window as unknown as { __altUps: boolean[] }).__altUps), 'Alt releases kept from the browser').toEqual([true, false]);
    expect(rec.outcome).toBe('moved');
    expect(rec.target).toBe(b.id);
    await expect.poll(() => linksOf(page, docId)).toEqual([b.id]);
    await expect(toast(page)).toContainText('Dokument verschoben');
    // the details of the source show the chip no more; the target's card carries the paperclip, the source's not
    await expect(chip(page, 'Umzugsliste')).toHaveCount(0);
    await expect(card(page, b.id).locator('[data-docclip="1"]')).toBeVisible();
    await expect(card(page, a.id).locator('[data-docclip="1"]')).toHaveCount(0);
    expect((await readStore<StoredDoc>(page, 'documents')).filter((d) => d.markdown.includes('Umzugsliste'))).toHaveLength(1);

    // one undo entry for lösen + verknüpfen: Strg+Z puts it back on the source alone
    await page.keyboard.press('Control+z');
    await expect.poll(() => linksOf(page, docId)).toEqual([a.id]);
    await expect(chip(page, 'Umzugsliste')).toBeVisible();
    await page.keyboard.press('Control+y');
    await expect.poll(() => linksOf(page, docId)).toEqual([b.id]);
  });

  test('(Anf. 5) Kasterl mit Umschalt auf ein Kasterl: Ring und Pille, die Büroklammer am Ziel zählt die Dokumente der Quelle mit; Strg+Z', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    const d1 = await newDocument(page, 'Reiseplan');
    const d2 = await newDocument(page, 'Packliste');
    // the board without a selection: card A carries two documents
    await gotoReady(page, '/');
    await expect.poll(() => clipCount(page, a.id)).toBe(2);
    const source = (await cardsInView(page)).find((c) => c.id === a.id);
    expect(source, 'card A in view').toBeTruthy();
    const [t] = await datedCardsInView(page, [a.id]);
    expect(t, 'a target card in view').toBeTruthy();
    const target = (await storedItems(page)).find((i) => i.id === t.id)!;
    const shown = target.title.length > 40 ? `${Array.from(target.title).slice(0, 39).join('')}…` : target.title;
    const from = { x: source!.r.x + 24, y: source!.r.y + 10 };
    const docCount = (await readStore<StoredDoc>(page, 'documents')).length;

    // lifted, then Shift: the board rests, the card under the pointer gets ring and pill; released, both documents hang on it too
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    let at = await glide(page, from, { x: from.x + 8, y: from.y + 6 }, 4);
    await expect(page.locator('[data-dragghost]')).toHaveCount(1);
    // r12fs/fs2 (Robin N056 point 4): one „Löschen“, the source cell's (before: every field in view)
    await expect.poll(() => visibleZones(page), 'a card drag shows one delete zone').toBe(1);
    await page.keyboard.down('Shift');
    // with Shift the „Löschen“ fields turn back into „+ Element“: nothing is deleted in this mode
    await expect.poll(() => visibleZones(page), 'with Shift no delete zone').toBe(0);
    at = await glide(page, at, mid(t.r), 20);
    await expect.poll(async () => (await takeRing(page))?.opacity ?? 0, 'the accent ring on the target').toBe(1);
    const r = (await takeRing(page))!.r;
    expect(Math.abs(r.x - (t.r.x - 3))).toBeLessThanOrEqual(1);
    expect(Math.abs(r.w - (t.r.w + 6))).toBeLessThanOrEqual(1);
    await expect(page.locator('[data-docpill="take"]')).toHaveText(`Dokumente an „${shown}“ übernehmen`);
    // r12fs/fs3 (W17): the pill below the lifted card, the ring with the paperclip badge on its top right corner
    const take = await badgeScene(page, t.r, '[data-docring="take"]', '[data-docpill="take"]');
    const lifted = await boxOf(page.locator('[data-dragghost]'));
    expect(take.pill!.y, 'the Shift-drop\'s pill below the lifted card').toBeGreaterThanOrEqual(lifted.y + lifted.height - 0.5);
    expect(Math.abs(take.clip!.x + take.clip!.w / 2 - (take.ring!.x + take.ring!.w - 1)), 'paperclip badge on the take ring\'s corner').toBeLessThanOrEqual(1.5);
    expect(Math.abs(take.clip!.y + take.clip!.h / 2 - (take.ring!.y + 1))).toBeLessThanOrEqual(1.5);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    // P16B2-B6: the press focused the source card and Shift would show its focus ring (:focus-visible, like a selection that is
    // none) – the focus is gone, as after Esc
    const sourceFocused = () => page.evaluate((id) => !!document.activeElement?.closest(`[data-itemid="${id}"]`), a.id);
    await expect.poll(sourceFocused, 'no focus ring on the source card').toBe(false);
    await expect.poll(() => linksOf(page, d1)).toEqual([a.id, t.id].sort());
    expect(await linksOf(page, d2)).toEqual([a.id, t.id].sort());
    await expect(toast(page)).toContainText('2 Dokumente übernommen');
    await expect.poll(() => clipCount(page, t.id)).toBe(2);
    // the card itself stayed where it was (no move into the target's cell), no copies
    const after = (await storedItems(page)).find((i) => i.id === a.id)!;
    expect({ week: after.week, columnId: after.columnId }).toEqual({ week: a.week, columnId: a.columnId });
    expect((await readStore<StoredDoc>(page, 'documents')).length, 'no copies').toBe(docCount);
    await expect(page.locator('[data-docring="take"]')).toHaveCount(0);

    // Strg+Z: one entry – both links go, the source keeps its documents
    await page.keyboard.press('Control+z');
    await expect.poll(() => linksOf(page, d1)).toEqual([a.id]);
    expect(await linksOf(page, d2)).toEqual([a.id]);
    await expect.poll(() => clipCount(page, t.id)).toBe(0);

    // with Shift over no card (a cell's foot) and released there: nothing changes, the card flies home
    const foot = await cellFoot(page, t.id);
    const src = (await cardsInView(page)).find((c) => c.id === a.id)!;
    const from2 = { x: src.r.x + 24, y: src.r.y + 10 };
    await page.mouse.move(from2.x, from2.y);
    await page.mouse.down();
    at = await glide(page, from2, { x: from2.x + 8, y: from2.y + 6 }, 4);
    await page.keyboard.down('Shift');
    await glide(page, at, foot, 16);
    expect((await takeRing(page))?.opacity ?? 0).toBe(0);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect.poll(() => page.locator('[data-dragghost]').count()).toBe(0);
    expect(await sourceFocused(), 'no focus ring after a Shift-drop beside a card either').toBe(false);
    const still = (await storedItems(page)).find((i) => i.id === a.id)!;
    expect({ week: still.week, columnId: still.columnId }).toEqual({ week: a.week, columnId: a.columnId });
    expect(await linksOf(page, d1)).toEqual([a.id]);
  });

  test('(P16B2-B2) am unteren Rand gehalten scrollt das Board von selbst, der Treffer wandert mit', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    await newDocument(page, 'Randnotiz');
    const before = await scrollArea(page);
    const lane = await boxOf(page.locator(`${SCENE} [data-boardlane]`).first());
    const view = await page.evaluate((scene) => {
      let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      const r = n!.getBoundingClientRect();
      return { x: r.left, bottom: r.top + n!.clientTop + n!.clientHeight, w: n!.clientWidth };
    }, SCENE);
    let at = await liftChip(page, 'Randnotiz');
    const edge = { x: view.x + view.w / 2, y: view.bottom - 12 };
    at = await glide(page, at, edge, 16);
    await expect.poll(async () => (await scrollArea(page)).top, 'the board scrolls down by itself').toBeGreaterThan(before.top + 150);
    // back up over the head strip: no ring, released there nothing is linked
    await glide(page, at, { x: edge.x, y: lane.y - 14 }, 12);
    await expectNoRing(page);
    const rec = await release(page);
    expect(rec.outcome).toBe('returned');
    expect(rec.edgeScrolled, 'pixels scrolled by the edge band').toBeGreaterThan(150);
  });
});

test.describe('r12c/p16b2: Kalender – Chip auf einen Block (1440, Maus)', { tag: ['@desktop', '@dokument', '@kalender'] }, () => {
  test('(Anf. 3) im Kalender trifft der Chip Blöcke, nie die freie Zeit; losgelassen hängt das Dokument an beiden', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await gotoReady(page, `/calendar?item=${a.id}`);
    await expect(sectionReady(page)).toBeVisible();
    const docId = await newDocument(page, 'Kalenderblatt');
    // a block of another task on the current page, wholly in view and not covered (r13-g6: the details on the right – the free
    // view lies left of them; before right of them)
    const block = await page.evaluate((own) => {
      const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]')?.getBoundingClientRect();
      const right = panel ? panel.left - 20 : innerWidth - 20;
      for (const el of document.querySelectorAll<HTMLElement>('[data-calpage="current"] [data-itemid]')) {
        const id = el.dataset.itemid!;
        if (id === own || el.parentElement?.closest(`[data-itemid="${id}"]`)) continue;
        const b = el.getBoundingClientRect();
        if (b.height < 22 || b.width < 40 || b.left < 20 || b.right > right || b.top < 260 || b.bottom > innerHeight - 40) continue;
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        if (hit && el.contains(hit)) return { id, r: { x: b.left, y: b.top, w: b.width, h: b.height } };
      }
      return null;
    }, a.id);
    expect(block, 'a block in view').not.toBeNull();
    // free time below the block's day: nothing
    let at = await liftChip(page, 'Kalenderblatt');
    const free = await page.evaluate((r) => {
      for (let y = r.y + r.h + 30; y < innerHeight - 40; y += 12) {
        const el = document.elementFromPoint(r.x + r.w / 2, y);
        if (el && !el.closest('[data-itemid]')) return { x: r.x + r.w / 2, y };
      }
      return null;
    }, block!.r);
    if (free) {
      at = await glide(page, at, free, 16);
      await expectNoRing(page);
    }
    await glide(page, at, mid(block!.r), 16);
    await expectRingOn(page, block!.r);
    await expect(pill(page)).toHaveText(/^An „.+“ anhängen$/);
    const rec = await release(page);
    expect(rec.outcome).toBe('linked');
    expect(rec.target).toBe(block!.id);
    await expect.poll(() => linksOf(page, docId)).toEqual([a.id, block!.id].sort());
    await expect(toast(page)).toContainText('Dokument angehängt');
  });

  test('(P16B2-B5) die Ablage-Liste mit dem Rad gescrollt, während der Chip über ihr steht: Ring und Pille folgen dem Chip unter dem Zeiger, losgelassen hängt das Dokument an ihm', async ({ page }) => {
    // R13-RB1-B4 (L-78): since r13-gk5 the open bar no longer fits beside the details in „Stunden“ at 1440 – the tray stands in
    // the calendar's head (measured; the shared axis grows with the seed's long range names, GK5 K3); 1920 wide keeps the bar
    // (900 high as before, so its list scrolls)
    await page.setViewportSize({ width: 1920, height: 900 });
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await gotoReady(page, `/calendar?item=${a.id}`);
    await expect(sectionReady(page)).toBeVisible();
    const docId = await newDocument(page, 'Ablageblatt');
    // the hour grid: beside the details the tray then stands as a sidebar (1440), its list scrolls
    const hours = page.getByRole('button', { name: 'Stunden anzeigen' }).first();
    if (await hours.count()) await hours.click();
    await expect(page.locator(`${SCENE} [data-calside="open"] [data-itemid]`).first()).toBeVisible();
    await page.waitForTimeout(300);
    // a chip in the upper part of the list, wholly in view
    const tray = await page.evaluate(() => {
      const side = document.querySelector<HTMLElement>('[data-tabscene="active"] [data-calside="open"]');
      if (!side) return null;
      const chips = [...side.querySelectorAll<HTMLElement>('[data-itemid]')];
      let list: HTMLElement | null = chips[0]?.parentElement ?? null;
      while (list && list !== side && !/(auto|scroll)/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
      if (!list || list === side) return null;
      const view = list.getBoundingClientRect();
      for (const el of chips) {
        const b = el.getBoundingClientRect();
        if (b.top < view.top + 40 || b.bottom > view.top + view.height / 2) continue;
        return { id: el.dataset.itemid!, at: { x: b.left + b.width / 2, y: b.top + b.height / 2 }, room: list.scrollHeight - list.clientHeight };
      }
      return null;
    });
    expect(tray, 'a chip in the tray sidebar').not.toBeNull();
    expect(tray!.room, 'the tray list scrolls').toBeGreaterThan(200);
    const items = await storedItems(page);
    const titleOf = (id: string) => {
      const t = items.find((i) => i.id === id)!.title;
      return t.length > 40 ? `${Array.from(t).slice(0, 39).join('')}…` : t;
    };
    /** The tray chip under the pointer now (the ghost aside) and its rectangle. */
    const under = (p: Point) =>
      page.evaluate(({ x, y }) => {
        const el = document
          .elementsFromPoint(x, y)
          .map((e) => e.closest<HTMLElement>('[data-itemid]'))
          .find((e) => e && !e.closest('[data-docghost]') && e.closest('[data-calside]'));
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { id: el.dataset.itemid!, r: { x: b.left, y: b.top, w: b.width, h: b.height } };
      }, p);
    let at = await liftChip(page, 'Ablageblatt');
    at = await glide(page, at, tray!.at, 16);
    const u0 = (await under(at))!;
    expect(u0.id).toBe(tray!.id);
    await expectRingOn(page, u0.r);
    await expect(pill(page)).toHaveText(`An „${titleOf(u0.id)}“ anhängen`);
    // the wheel over the tray: the list moves under the held chip – ring and pill name the chip that is under the pointer now
    await page.mouse.wheel(0, 150);
    await expect.poll(async () => (await under(at))?.id, 'the wheel moved the tray').not.toBe(u0.id);
    // between two chips (a group's head) a few pixels more
    for (let i = 0; i < 6 && !(await under(at)); i++) {
      await page.mouse.wheel(0, 24);
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(150);
    const u1 = (await under(at))!;
    expect(u1, 'a tray chip under the pointer after the wheel').not.toBeNull();
    expect(u1.id).not.toBe(u0.id);
    await expect(pill(page)).toHaveText(`An „${titleOf(u1.id)}“ anhängen`);
    await expectRingOn(page, u1.r);
    const rec = await release(page);
    expect(rec.outcome).toBe('linked');
    expect(rec.target, 'the drop takes the chip under the pointer, not the one before the wheel').toBe(u1.id);
    await expect.poll(() => linksOf(page, docId)).toEqual([a.id, u1.id].sort());
  });
});

// ── r12fs/fs3 Anf. 5–6 (FS-E9, P16B2-B1, W17): the ghost as a badge right below the pointer, the pill below it, the target's ring
// with a paperclip badge on its top right corner – the target stays legible (Leitung 16b2: ghost and pill covered it) ──

interface BadgeScene {
  ghost: Rect & { layoutW: number; layoutH: number };
  pill: Rect | null;
  ring: Rect | null;
  clip: Rect | null;
  /** What elementsFromPoint finds first at the target's title start (left + 14, top + 10). */
  title: { id: string | null; inGhost: boolean; inPill: boolean };
}

async function badgeScene(page: Page, target: Rect, ringSel = '[data-docring="1"]', pillSel = '[data-docpill="1"]'): Promise<BadgeScene> {
  return page.evaluate(
    ({ t, ringSel, pillSel }) => {
      const rect = (el: Element | null) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      };
      const ghost = document.querySelector<HTMLElement>('[data-docghost]');
      const ring = document.querySelector(ringSel);
      const hit = document.elementsFromPoint(t.x + 14, t.y + 10)[0] ?? null;
      return {
        ghost: { ...rect(ghost)!, layoutW: ghost?.offsetWidth ?? 0, layoutH: ghost?.offsetHeight ?? 0 },
        pill: rect(document.querySelector(pillSel)),
        ring: rect(ring),
        clip: rect(ring?.querySelector('[data-docringclip]') ?? null),
        title: { id: hit?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null, inGhost: !!hit?.closest('[data-docghost]'), inPill: !!hit?.closest('[data-docpill]') },
      };
    },
    { t: target, ringSel, pillSel },
  );
}

const cuts = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;

/**
 * Held over `target` at `pointer`: the ghost (a badge, at most 200 × 28 px) stands at least 8 px right below the pointer, the
 * target's title start is reached (not ghost, not pill), the pill stands below the ghost and cuts the target nowhere, the
 * paperclip badge (18 ± 1 px) has its middle on the ring's top right corner and touches the ghost nowhere.
 */
async function expectBadgeOrder(page: Page, pointer: Point, target: { id: string; r: Rect }): Promise<void> {
  // the badge springs out from the chip's place: wait for its end
  await expect
    .poll(async () => {
      const g = (await badgeScene(page, target.r)).ghost;
      return Math.min(g.x - pointer.x, g.y - pointer.y);
    }, 'the ghost right below the pointer')
    .toBeGreaterThanOrEqual(8);
  await expect.poll(async () => (await badgeScene(page, target.r)).pill !== null, 'the pill shows').toBe(true);
  await page.waitForTimeout(250);
  const s = await badgeScene(page, target.r);
  expect(s.ghost.x - pointer.x, 'ghost right of the pointer').toBeGreaterThanOrEqual(8);
  expect(s.ghost.y - pointer.y, 'ghost below the pointer').toBeGreaterThanOrEqual(8);
  expect(s.ghost.layoutW, 'badge at most 200 px wide').toBeLessThanOrEqual(200);
  expect(s.ghost.layoutH, 'badge 28 px high').toBe(28);
  expect(s.title, 'the target\'s title start is reached').toEqual({ id: target.id, inGhost: false, inPill: false });
  expect(s.pill!.y, 'the pill below the ghost').toBeGreaterThanOrEqual(s.ghost.y + s.ghost.h - 0.5);
  expect(cuts(s.pill!, target.r), 'the pill cuts the target').toBe(false);
  expect(Math.abs(s.clip!.w - 18), 'paperclip badge 18 px').toBeLessThanOrEqual(1);
  expect(Math.abs(s.clip!.h - 18)).toBeLessThanOrEqual(1);
  expect(Math.abs(s.clip!.x + s.clip!.w / 2 - (s.ring!.x + s.ring!.w - 1)), 'badge middle on the ring\'s right edge').toBeLessThanOrEqual(1.5);
  expect(Math.abs(s.clip!.y + s.clip!.h / 2 - (s.ring!.y + 1)), 'badge middle on the ring\'s top edge').toBeLessThanOrEqual(1.5);
  expect(cuts(s.clip!, s.ghost), 'paperclip badge and ghost apart').toBe(false);
}

test.describe('r12fs/fs3: Dokument-Chip – Abzeichen am Zeiger, Pille darunter, Büroklammer am Ziel (1440, Maus)', { tag: ['@desktop', '@dokument', '@board', '@kalender'] }, () => {
  test('Board: Geist rechts unterhalb des Zeigers, Titel des Ziels frei, Pille schneidet das Ziel nicht, Büroklammer an der Ring-Ecke; an der rechten oberen Ecke des Ziels kein Zusammenstoß; am unteren und rechten Fensterrand klappt die Gruppe um', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    await newDocument(page, 'Abzeichenblatt');
    // a card with room right of it for the badge (it folds left only at the window's edge)
    const found = (await datedCardsInView(page, [a.id])).find((c) => c.r.x + c.r.w * 0.4 + 240 < page.viewportSize()!.width);
    expect(found, 'a card in view beside the details').toBeTruthy();
    const b = found!;
    let at = await liftChip(page, 'Abzeichenblatt');
    // over the card's middle (a little left, so the badge has the card's right part beside it)
    at = await glide(page, at, { x: b.r.x + b.r.w * 0.4, y: b.r.y + b.r.h / 2 }, 16);
    await expectRingOn(page, b.r);
    await expectBadgeOrder(page, at, b);
    if (process.env.APP_SHOTS) await page.screenshot({ path: `${process.env.APP_SHOTS}/abzeichen-board.png`, clip: { x: Math.max(0, b.r.x - 40), y: Math.max(0, b.r.y - 40), width: Math.min(520, b.r.w + 300), height: b.r.h + 120 } });
    // W17: the pointer near the target's top right corner – ghost and paperclip badge stay apart, the ring stays on the card
    at = await glide(page, at, { x: b.r.x + b.r.w - 6, y: b.r.y + 4 }, 8);
    await expectRingOn(page, b.r);
    await page.waitForTimeout(300);
    const corner = await badgeScene(page, b.r);
    expect(cuts(corner.clip!, corner.ghost), 'badge and ghost apart at the corner').toBe(false);
    // the window's lower edge: the group folds above the pointer, wholly in the window
    const win = page.viewportSize()!;
    at = await glide(page, at, { x: b.r.x + 40, y: win.height - 12 }, 12);
    await expect.poll(async () => (await badgeScene(page, b.r)).ghost.y + (await badgeScene(page, b.r)).ghost.h, 'folded above the pointer').toBeLessThanOrEqual(at.y - 8);
    const low = await badgeScene(page, b.r);
    expect(low.ghost.y, 'in the window').toBeGreaterThanOrEqual(0);
    if (low.pill) expect(low.pill.y + low.pill.h, 'the pill above the folded ghost').toBeLessThanOrEqual(low.ghost.y + 0.5);
    // the window's right edge: left of the pointer
    at = await glide(page, at, { x: win.width - 12, y: b.r.y + b.r.h / 2 }, 12);
    await expect.poll(async () => { const g = (await badgeScene(page, b.r)).ghost; return g.x + g.w; }, 'left of the pointer at the right edge').toBeLessThanOrEqual(at.x - 8);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-docghost]')).toHaveCount(0);
  });

  test('Board, unterer Fensterrand (FS3-ZIEHEN-KALENDER-B3/B4): über dem unteren Teil eines Kasterls klappt die Gruppe über das Kasterl, sein Titel bleibt frei; bei langem Titel behält das Symbol seine 13 px', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    const title = 'Faltblatt mit einem recht langen Titel für die Breite';
    await newDocument(page, title);
    const iconWidth = (sel: string) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().width);
    // B4: the symbol of the details chip keeps its 13 px beside the long title
    expect(await chip(page, title).locator('svg').first().evaluate((el) => el.getBoundingClientRect().width), 'chip symbol 13 px').toBeGreaterThanOrEqual(12.5);
    // a card of 40–80 px with room right of it, scrolled so that its bottom stands 54 px above the window's lower edge: the pointer
    // in its lower part lies in the fold zone and above the edge's auto-scroll zone (60 px)
    const win = page.viewportSize()!;
    const pick = (await cardsInView(page, [a.id])).find((c) => c.r.h >= 40 && c.r.h <= 80 && c.r.x + c.r.w * 0.4 + 240 < win.width);
    expect(pick, 'a card of 40–80 px beside the details').toBeTruthy();
    const goal = win.height - 54;
    await page.evaluate(
      ({ scene, delta }) => {
        let n = document.querySelector<HTMLElement>(`${scene} [data-boardlane]`)!.parentElement;
        while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
        n!.scrollTop += delta;
      },
      { scene: SCENE, delta: pick!.r.y + pick!.r.h - goal },
    );
    await expect.poll(async () => { const r = await boxOf(card(page, pick!.id)); return Math.abs(r.y + r.height - goal) <= 2; }, 'the card scrolled to the lower edge').toBe(true);
    await page.waitForTimeout(300);
    const box = await boxOf(card(page, pick!.id));
    const b = { id: pick!.id, r: { x: box.x, y: box.y, w: box.width, h: box.height } };
    expect(Math.abs(b.r.y + b.r.h - goal), 'the card’s bottom at the goal').toBeLessThanOrEqual(2);
    const lifted = await liftChip(page, title);
    await glide(page, lifted, { x: b.r.x + b.r.w * 0.4, y: b.r.y + b.r.h - 12 }, 16);
    await expectRingOn(page, b.r);
    // folded above the pointer, and above the card's ring: the ghost's bottom stands above the ring's top
    await expect
      .poll(async () => {
        const s = await badgeScene(page, b.r);
        return s.ring ? s.ring.y - (s.ghost.y + s.ghost.h) : -99;
      }, 'the folded badge above the target’s ring')
      .toBeGreaterThanOrEqual(4);
    await page.waitForTimeout(250);
    const s = await badgeScene(page, b.r);
    expect(s.title, 'the target’s title start is reached (not ghost, not pill)').toEqual({ id: b.id, inGhost: false, inPill: false });
    expect(s.ghost.y, 'the badge in the window').toBeGreaterThanOrEqual(0);
    expect(s.ghost.layoutH, 'badge 28 px high').toBe(28);
    expect(s.pill, 'the pill shows').not.toBeNull();
    expect(s.pill!.y + s.pill!.h, 'the pill above the folded ghost').toBeLessThanOrEqual(s.ghost.y + 0.5);
    expect(s.pill!.y, 'the pill in the window').toBeGreaterThanOrEqual(0);
    expect(cuts(s.ghost, b.r), 'the badge cuts the target nowhere').toBe(false);
    // B4: the ghost's symbol keeps its 13 px beside the long title (the badge is at most 200 px wide)
    expect(await iconWidth('[data-docghost] svg'), 'ghost symbol 13 px').toBeGreaterThanOrEqual(12.5);
    if (process.env.APP_SHOTS) await page.screenshot({ path: `${process.env.APP_SHOTS}/abzeichen-unten.png`, clip: { x: Math.max(0, b.r.x - 40), y: Math.max(0, b.r.y - 120), width: Math.min(520, b.r.w + 300), height: Math.min(win.height - Math.max(0, b.r.y - 120), b.r.h + 160) } });
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-docghost]')).toHaveCount(0);
  });

  test('Kalender: auf einem Block dieselbe Reihenfolge – Geist rechts unterhalb, Titel frei, Pille unter dem Geist, Büroklammer an der Ring-Ecke; losgelassen hängt das Dokument an', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await gotoReady(page, `/calendar?item=${a.id}`);
    await expect(sectionReady(page)).toBeVisible();
    const docId = await newDocument(page, 'Blockblatt');
    // a compact block of another task (time ranges: 26 or 42 px), wholly in view and not covered, room below it for the pill
    // (r13-g6: the details on the right – the block left of them; the ghost's room to the right is the window's, as before)
    const block = await page.evaluate((own) => {
      const panel = document.querySelector('[data-tabscene="active"] [data-panel="details"]')?.getBoundingClientRect();
      const right = panel ? panel.left - 20 : innerWidth;
      for (const el of document.querySelectorAll<HTMLElement>('[data-calpage="current"] [data-itemid]')) {
        const id = el.dataset.itemid!;
        if (id === own || el.parentElement?.closest(`[data-itemid="${id}"]`)) continue;
        const b = el.getBoundingClientRect();
        if (b.height < 22 || b.height > 48 || b.width < 80 || b.left < 20 || b.right > right || b.left + b.width * 0.4 + 240 > innerWidth || b.top < 260 || b.bottom > innerHeight - 120) continue;
        const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        if (hit && el.contains(hit)) return { id, r: { x: b.left, y: b.top, w: b.width, h: b.height } };
      }
      return null;
    }, a.id);
    expect(block, 'a compact block in view').not.toBeNull();
    let at = await liftChip(page, 'Blockblatt');
    at = await glide(page, at, { x: block!.r.x + block!.r.w * 0.4, y: block!.r.y + block!.r.h / 2 }, 16);
    await expectRingOn(page, block!.r);
    await expectBadgeOrder(page, at, block!);
    if (process.env.APP_SHOTS) await page.screenshot({ path: `${process.env.APP_SHOTS}/abzeichen-kalender.png`, clip: { x: Math.max(0, block!.r.x - 40), y: Math.max(0, block!.r.y - 40), width: Math.min(520, block!.r.w + 300), height: block!.r.h + 120 } });
    const rec = await release(page);
    expect(rec.outcome).toBe('linked');
    expect(rec.target).toBe(block!.id);
    await expect.poll(() => linksOf(page, docId)).toEqual([a.id, block!.id].sort());
  });
});

// ── Renders (criterion (b)): the chip drag's own render window – nothing but the pill renders while dragging ──

const SPARED = ['BoardScreen', 'Board', 'WeekRow', 'Card', 'CellBackground', 'AddField', 'SlotFrame', 'CurrentWeekCorner', 'Topbar', 'DragLayer', 'Inspector', 'InspectorOverlay', 'DetailsSide', 'DocumentChips', 'DocChipDragLayer', 'DocChipGhost'];

test.describe('r12c/p16b2: kein Render je Frame beim Chip-Drag @desktop', { tag: ['@desktop', '@dokument', '@messung'] }, () => {
  test('(b) Ziehen über Kasterl und Zellen: nur die Pille rendert, einmal je Zielwechsel; Gegenfall beim Drop: das Ziel-Kasterl; Drop aus dem letzten Treffer', async ({ page }) => {
    await gotoReady(page, '/?hud=1');
    const a = await plainTask(page);
    await openDetails(page, a.id, '&hud=1');
    const docId = await newDocument(page, 'Messblatt');
    const [b, c] = await datedCardsInView(page, [a.id]);
    expect(c, 'two cards of dated tasks in view').toBeTruthy();
    const foot = await cellFoot(page, b.id);
    await page.waitForTimeout(300);
    let at = await liftChip(page, 'Messblatt');
    let moves = 0;
    const leg = async (to: Point, steps = 12) => {
      at = await glide(page, at, to, steps);
      moves += steps;
      await page.waitForTimeout(60);
    };
    await leg(foot); // a cell: nothing
    await leg(mid(b.r)); // B (crossing other cards on the way)
    await leg(mid(c.r)); // C
    await leg(foot); // nothing
    await leg(mid(b.r)); // B again – the last hit
    // 30 moves inside B: the target stays, nothing renders
    for (let i = 0; i < 30; i++) {
      await page.mouse.move(mid(b.r).x + ((i % 5) - 2) * 3, mid(b.r).y + ((i % 3) - 1) * 2);
      await page.waitForTimeout(16);
      moves += 1;
    }
    const rec = await release(page);
    console.log(`chip drag renders: drag ${JSON.stringify(rec.drag)} drop ${JSON.stringify(rec.drop)} changes ${rec.targetChanges} moves ${moves}`);
    expect(rec.drag, 'the drag window was measured (Perf-HUD on)').not.toBeNull();
    expect(rec.drop).not.toBeNull();
    expect(moves).toBeGreaterThanOrEqual(90);
    expect(rec.targetChanges, 'B, C, none, B at least').toBeGreaterThanOrEqual(4);
    expect(moves - rec.targetChanges, 'far more moves than changes of the target').toBeGreaterThanOrEqual(30);
    // counter case in the drag window: the pill renders on a change of the target – never per frame
    expect(rec.drag!.DocChipPill ?? 0).toBeGreaterThan(0);
    expect(rec.drag!.DocChipPill ?? 0).toBeLessThanOrEqual(rec.targetChanges);
    for (const name of SPARED) expect(rec.drag![name] ?? 0, `${name} while dragging`).toBe(0);
    // the drop: the last hit (B), the counter case its card's render; the board, rows and cells 0
    expect(rec.target).toBe(b.id);
    expect(rec.outcome).toBe('linked');
    expect(rec.drop!.Card ?? 0, 'counter case: the target card renders').toBeGreaterThanOrEqual(1);
    for (const name of ['Board', 'WeekRow', 'CellBackground', 'AddField', 'SlotFrame', 'CurrentWeekCorner', 'DragLayer', 'DocumentChips']) expect(rec.drop![name] ?? 0, `${name} at the drop`).toBe(0);
    await expect.poll(() => linksOf(page, docId)).toEqual([a.id, b.id].sort());
  });
});

// ── The other direction (criterion (d)): the chip drag leaves the board's drag system alone ──

async function gestureState(page: Page): Promise<{ lock: number; layers: number }> {
  return page.evaluate(() => {
    const g = window as unknown as { __appGestureKeyLock?: { count: number }; __appEscapeLayers?: { layers: unknown[] } };
    return { lock: g.__appGestureKeyLock?.count ?? 0, layers: g.__appEscapeLayers?.layers.length ?? 0 };
  });
}

async function visibleZones(page: Page): Promise<number> {
  return page.locator(`${SCENE} [data-deletezone]`).evaluateAll((els) => els.filter((e) => Number(getComputedStyle(e).opacity) > 0.01).length);
}

test.describe('r12c/p16b2: die Gegenrichtung – Board, Kalender und Handy bleiben unberührt', { tag: ['@desktop', '@dokument', '@board', '@kalender'] }, () => {
  test('(d) keine Löschflächen, kein Board-Geist, „Aktuelle KW“ unverändert, Phase bleibt IDLE; Esc bricht ab; danach Board-Drag, Kalender-Zug und Handy-Drag wie gewohnt', async ({ page }) => {
    await gotoReady(page, '/');
    const a = await plainTask(page);
    await openDetails(page, a.id);
    const docId = await newDocument(page, 'Gegenprobe');
    const [b, c] = await cardsInView(page, [a.id]);
    const cue = await currentWeekButton(page).count();
    const rest = await gestureState(page);
    expect(rest.lock).toBe(0);

    // lifted over a card: no delete zone, no board ghost, the corner as before; the chip drag holds the key lock (Esc is its)
    let at = await liftChip(page, 'Gegenprobe');
    at = await glide(page, at, mid(b.r), 16);
    await expectRingOn(page, b.r);
    expect(await visibleZones(page), 'no delete zone during a chip drag').toBe(0);
    await expect(page.locator('[data-dragghost]')).toHaveCount(0);
    expect(await currentWeekButton(page).count()).toBe(cue);
    expect((await gestureState(page)).lock).toBe(1);
    // Esc: back home, nothing linked, the details stay open (the drag took the Esc)
    await page.keyboard.press('Escape');
    await expectNoRing(page);
    const cancelled = await release(page);
    expect(cancelled.outcome).toBe('cancelled');
    expect(cancelled.boardPhaseSeen).toBe(0);
    expect(await linksOf(page, docId)).toEqual([a.id]);
    await expect(details(page)).toBeVisible();
    expect(await gestureState(page)).toEqual(rest);

    // a whole drag onto C: the board's drag phase never left PHASE_IDLE
    at = await liftChip(page, 'Gegenprobe');
    await glide(page, at, mid(c.r), 16);
    const linked = await release(page);
    expect(linked.outcome).toBe('linked');
    expect(linked.boardPhaseSeen, 'DragShared.phase stayed PHASE_IDLE').toBe(0);
    expect(await gestureState(page)).toEqual(rest);
    expect(await visibleZones(page)).toBe(0);

    // the board's own drag afterwards: C lifted shows the delete zones and lands one column to the right
    const heads = await page.locator(`${SCENE} [data-colhead]`).evaluateAll((els) => els.map((e) => ({ id: e.getAttribute('data-colhead')!, x: e.getBoundingClientRect().left })));
    const before = (await storedItems(page)).find((i) => i.id === c.id)!;
    const col = heads.findIndex((h) => h.id === before.columnId);
    const next = heads[col + 1] ?? heads[col - 1];
    const from = { x: c.r.x + 24, y: c.r.y + 10 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    at = await glide(page, from, { x: from.x + 8, y: from.y + 6 }, 4);
    await expect.poll(() => visibleZones(page), 'the board drag shows its delete zones').toBeGreaterThan(0);
    await expect(page.locator('[data-dragghost]')).toHaveCount(1);
    await glide(page, at, { x: next.x + (from.x - heads[col].x), y: from.y + 6 }, 20);
    await page.waitForTimeout(120);
    await page.mouse.up();
    await expect.poll(async () => (await storedItems(page)).find((i) => i.id === c.id)!.columnId).toBe(next.id);
    await expect.poll(() => visibleZones(page)).toBe(0);

    // the calendar: Anlegen per Zug on the free surface shows its preview and creates
    await ansicht(page, 'Kalender');
    await expect(page).toHaveURL(/\/calendar/);
    await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
    // r14-gf9: the hour axis of the active scene – the board (mounted, hidden) now draws a card's start time as a text of its own
    // („10:00“ of „Mo 10:00–11:00“), which came first in the page
    await expect(page.locator(SCENE).getByText('10:00', { exact: true }).first()).toBeVisible();
    await page.waitForTimeout(400);
    const y9 = (await boxOf(page.locator(SCENE).getByText('09:00', { exact: true }).first())).y + 14;
    const y10 = (await boxOf(page.locator(SCENE).getByText('10:00', { exact: true }).first())).y + 8;
    const x = await page.evaluate(
      ({ top, bottom }) => {
        for (const col of document.querySelectorAll('[data-calpage="current"] [aria-label^="Mo "], [data-calpage="current"] [aria-label^="Di "], [data-calpage="current"] [aria-label^="Mi "], [data-calpage="current"] [aria-label^="Do "]')) {
          const r = col.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          let free = true;
          for (let y = top; y <= bottom && free; y += 8) {
            const el = document.elementFromPoint(cx, y);
            free = !!el && !el.closest('[data-itemid]') && !el.closest('[role="button"]');
          }
          if (free) return cx;
        }
        return null;
      },
      { top: y9 - 4, bottom: y10 + 8 },
    );
    expect(x, 'a free day column 09:00–10:00').not.toBeNull();
    await page.mouse.move(x!, y9);
    await page.mouse.down();
    await glide(page, { x: x!, y: y9 }, { x: x!, y: y10 }, 16);
    await expect(page.locator('[data-calpage="current"] [data-calcreate="shown"]')).toHaveCount(1);
    await page.mouse.up();
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' })).toBeFocused();
    await page.keyboard.press('Escape');

    // the phone board (390 px): a card lifted with the mouse shows the board's ghost, Esc puts it back
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoReady(page, '/');
    const pc = await page.evaluate((week) => {
      const cs = [...document.querySelectorAll(`[data-mpage="${week}"] [data-itemid]`)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 200 && r.top > 160 && r.bottom < innerHeight - 160);
      return cs[0] ? { x: cs[0].left + 60, y: cs[0].top + cs[0].height / 2 } : null;
    }, W41);
    expect(pc, 'a phone card in view').not.toBeNull();
    await page.mouse.move(pc!.x, pc!.y);
    await page.mouse.down();
    await glide(page, pc!, { x: pc!.x + 4, y: pc!.y + 60 }, 16);
    await expect(page.locator('[data-dragghost]')).toHaveCount(1);
    await expect.poll(() => page.locator('[data-dragghost]').evaluate((e) => Number(getComputedStyle(e).opacity))).toBeGreaterThan(0.9);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(() => page.locator('[data-dragghost]').count()).toBe(0);
  });
});
