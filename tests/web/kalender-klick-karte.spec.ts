// Klick und Karte im Kalender (r13-kd3; Auftrag runde13-los-m, Paket KD3; KD-E3 A, V429; N098
// N111). Maus 1440 × 900:
// - One click on a calendar item – a block in the hour grid, an item in a section (Zeitbereiche), an all-day item, a tray chip –
//   selects it, opens the detail card and puts the caret at the end of the title IN THE ITEM (the card has no title field, its
//   reading title steps aside while the sheet is open – requirement 5); a click beside it closes both and creates nothing.
// - A second click into the text puts the caret there (± 1 character), a double click marks exactly the word, a triple click the
//   whole title (timedMouse, L-42); a drag of 4 px and more moves the item – over the text while it is only selected, beside the
//   text while it writes (BM-12, U-E8).
// - The card stands at the item's sheet and follows it line by line without a render of its own, its side kept (requirement 6).
// - Opening and switching the card over all four kinds renders no day column and not the calendar (Gegenfall: a new item renders
//   its day); the grid stays where it is (0 px), in the sections and in the hour grid.
// - Esc ends the writing (the card stays, the keys act on the item: Entf asks once, ← pages), a second Esc closes the card
//   (requirement 3); the card's head carries „Aufgabe · Termin“, its chips change day, stage, column, compartment and label with
//   one undo entry each (requirements 7 and 8); the label's name stands in the item (requirement 9).
// - iPad 820 (touch): the first tap writes as the mouse's click, the timed block's grips stand, the end grip a circle over the sheet
//   on the time edge (requirements 2 and 4). R14-GF6-G1: where the day cannot give a readable field (the week upright, the web's
//   1180 and 1366 across with the grip column) the title is written in the card's head – nothing lies over the day before.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdPointOf, installRenderCounter, mouseDrag, type Point, readRenderCount, startRenderCount, test, timedMouse, touchDrag } from './fixtures';
import { anlegenAmOrt, geistArt } from './kalenderFlaeche';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const LONG_TITLE = 'Anrufen bei der Hausverwaltung wegen der Heizung im Stiegenhaus. Danach gleich den Termin beim Zahnarzt auf Montag legen';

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
const ITEMS = [
  item('kk-block', 'col-1', 'Datenanalyse mit Anna', { date: '2026-10-07', start: '10:30', end: '11:30' }),
  item('kk-long', 'col-2', LONG_TITLE, { date: '2026-10-07', start: '09:00', end: '09:30' }),
  item('kk-kurz', 'col-3', 'Kurz', { date: '2026-10-06', start: '10:00', end: '10:30' }),
  item('kk-other', 'col-2', 'Lesekreis', { date: '2026-10-08', start: '15:00', end: '16:00' }),
  item('kk-section', 'col-3', 'Paket abholen', { date: '2026-10-08', timeRangeId: 'tr-nachmittag' }),
  item('kk-allday', 'col-4', 'Geburtstag Anna', { date: '2026-10-09' }),
  item('kk-tray', 'col-1', 'Steuer machen'),
];

/** The label of the Sport column (col-3) and its compartments (requirements 8 and 9). */
const LABEL = { id: 'kk-lab', name: 'Ausdauer', icon: 'dumbbell', columnId: 'col-3', order: 0, createdAt: T, updatedAt: T };
const SLOTS = [
  { id: 'kk-drinnen', label: 'Drinnen' },
  { id: 'kk-draussen', label: 'Draußen' },
];
const LABELED = [
  item('kl-sec', 'col-3', 'Laufen gehen', { date: '2026-10-08', timeRangeId: 'tr-vormittag', labelId: 'kk-lab' }),
  item('kl-all', 'col-3', 'Turnier', { date: '2026-10-09', labelId: 'kk-lab' }),
  item('kl-tray', 'col-3', 'Schuhe kaufen', { labelId: 'kk-lab' }),
  item('kl-grid', 'col-3', 'Krafttraining', { date: '2026-10-07', start: '16:00', end: '17:30', labelId: 'kk-lab' }),
  item('kl-short', 'col-3', 'Dehnen', { date: '2026-10-06', start: '16:00', end: '16:30', labelId: 'kk-lab' }),
];

/**
 * The scene: the items replaced in the database (columns and the three ranges of the seed stay), the calendar loads again;
 * `labeled` – the label scene: the Sport column with the label „Ausdauer“ and two compartments, four labeled items.
 */
async function scene(page: Page, opts: { labeled?: boolean; width?: number; height?: number } = {}): Promise<void> {
  await page.setViewportSize({ width: opts.width ?? 1440, height: opts.height ?? 900 });
  await gotoReady(page, SEED);
  await page.evaluate(
    ({ items, labels, slots }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'labels', 'columns'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of items) tx.objectStore('items').put(r);
          for (const l of labels) tx.objectStore('labels').put(l);
          if (slots) {
            const cols = tx.objectStore('columns');
            const g = cols.get('col-3');
            g.onsuccess = () => cols.put({ ...g.result, slots });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items: opts.labeled ? LABELED : ITEMS, labels: opts.labeled ? [LABEL] : [], slots: opts.labeled ? SLOTS : null },
  );
  await gotoReady(page, '/calendar');
  await expect(item$(page, opts.labeled ? 'kl-sec' : 'kk-section')).toBeVisible({ timeout: 60_000 });
}

/** The stored item (the database after the store's write). */
async function stored(page: Page, id: string): Promise<Record<string, unknown>> {
  return page.evaluate(
    (key) =>
      new Promise<Record<string, unknown>>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').get(key);
          g.onsuccess = () => {
            db.close();
            resolve(g.result ?? {});
          };
        };
      }),
    id,
  );
}

/** Esc until neither a title nor the card is open (the cancelled drag keeps the title open, U-E8). */
async function closeAll(page: Page): Promise<void> {
  for (let i = 0; i < 3 && (await card(page).count()) > 0; i++) await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  // beyond the double-tap window (350 ms): the next click on the same spot is a new click, not the second of a double click
  await page.waitForTimeout(450);
}

/** The opacity of an item (0.35 while it is the source of a drag). */
const opacityOf = (page: Page, id: string) => item$(page, id).evaluate((el) => Number(getComputedStyle(el).opacity));

async function hours(page: Page, shown = 'kk-block'): Promise<void> {
  await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
  await expect(item$(page, shown)).toBeVisible();
  await page.waitForTimeout(300);
}

const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);
/** The item on the visible page (block, section, all-day) or in the tray. */
const item$ = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();

/** Where the focus is: a field inside which item (or the card), its caret and text. */
async function focus(page: Page): Promise<{ in: string | null; inCard: boolean; tag: string; start: number; end: number; value: string }> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLTextAreaElement | null;
    return {
      in: el?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null,
      inCard: !!el?.closest('[data-detailcard]'),
      tag: el?.tagName ?? '',
      start: el?.selectionStart ?? -1,
      end: el?.selectionEnd ?? -1,
      value: el?.value ?? '',
    };
  });
}

/** Clicks an item a little below its top, on the title (clear of the checkbox at the right). */
async function clickItem(page: Page, loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  const p = { x: b.x + Math.min(24, b.width / 3), y: b.y + Math.min(10, b.height / 2) };
  await page.mouse.click(p.x, p.y);
  return p;
}

/** The card once its unfolding has ended. */
async function settledCard(page: Page): Promise<{ x: number; y: number; width: number; height: number; side: string }> {
  await expect(card(page)).toBeVisible();
  await expect.poll(() => card(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  const b = await boxOf(card(page));
  return { ...b, side: (await card(page).getAttribute('data-side')) ?? '' };
}

/**
 * R14-KR1-L1: waits until an item of the visible page stands – its page is the current one, its middle is its own and its box is
 * exactly the same over ten frames (the glide of a page turned is over; a box read before is the place of a moment). A condition,
 * no fixed pause (L-42).
 */
async function standsStill(page: Page, id: string): Promise<void> {
  const still = () =>
    page.evaluate(
      (sel) =>
        new Promise<boolean>((resolve) => {
          let first = '';
          let frames = 0;
          const step = () => {
            const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.getClientRects().length > 0);
            const r = el?.getBoundingClientRect();
            if (!el || !r || !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) return resolve(false);
            const box = [r.x, r.y, r.width, r.height].join('|');
            first ||= box;
            if (box !== first) return resolve(false);
            if (++frames > 10) return resolve(true);
            requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
      `${CUR} [data-itemid="${id}"]`,
    );
  await expect.poll(still, { message: `${id}: steht auf der Seite, die zu sehen ist` }).toBe(true);
}

/**
 * The item's open title: the field focused in the item, the caret at the end, the card without a field. r14-gl4 (G-E9,
 * N372): the card's reading title stays with the same text (before: it stepped
 * aside while the sheet was open).
 */
async function expectTitleOpenAtEnd(page: Page, id: string): Promise<void> {
  await expect(card(page)).toHaveAttribute('data-detailcard', id);
  await expect.poll(async () => (await focus(page)).in, { message: `${id}: Fokus im Titel am Kasterl` }).toBe(id);
  const f = await focus(page);
  expect(f.tag, `${id}: ein Textfeld`).toBe('TEXTAREA');
  expect(f.inCard, `${id}: nicht in der Karte`).toBe(false);
  expect([f.start, f.end], `${id}: Cursor am Ende`).toEqual([f.value.length, f.value.length]);
  await expect(card(page).locator('textarea, input'), `${id}: die Karte hat kein Titelfeld`).toHaveCount(0);
  await expect(card(page).locator('[data-cardtitle="full"]'), `${id}: der Lesetitel der Karte bleibt mit demselben Text`).toHaveText(f.value);
}

/**
 * R14-GF6-G1/G2/B1 (N214-5): where the item's own day cannot give
 * a readable field, its open title is written in the card's head – focused there, the caret at the end; the item opens no sheet.
 */
async function expectTitleOpenInCard(page: Page, id: string): Promise<void> {
  await expect(card(page)).toHaveAttribute('data-detailcard', id);
  await expect.poll(async () => (await focus(page)).inCard, { message: `${id}: Fokus im Titel im Kopf der Karte` }).toBe(true);
  const f = await focus(page);
  expect(f.tag, `${id}: ein Textfeld`).toBe('TEXTAREA');
  expect([f.start, f.end], `${id}: Cursor am Ende`).toEqual([f.value.length, f.value.length]);
  await expect(card(page).locator('[data-cardtitle="field"] textarea'), `${id}: das Titelfeld steht im Kopf der Karte`).toHaveCount(1);
  await expect(item$(page, id).locator('[data-blockedit]'), `${id}: das Kasterl öffnet kein Blatt`).toHaveCount(0);
}

/** The item stays inside its day column (± 0.5 px) – nothing of it, no sheet, in the day before or after. */
async function expectInColumn(page: Page, id: string, day: { left: number; right: number }): Promise<void> {
  const b = await boxOf(item$(page, id));
  expect(b.x, `${id}: beginnt in seiner Tagesspalte`).toBeGreaterThanOrEqual(day.left - 0.5);
  expect(b.x + b.width, `${id}: endet in seiner Tagesspalte`).toBeLessThanOrEqual(day.right + 0.5);
  await expect(page.locator(`${CUR} [data-blockedit]`), 'kein Blatt über den Tagen').toHaveCount(0);
}

/** The x of the middle of the character range [from, to) of the item's open title field (canvas measure in its font). */
async function fieldCharX(page: Page, id: string, from: number, to: number): Promise<Point> {
  return page.evaluate(
    ({ key, a, b }) => {
      const el = document.querySelector(`[data-tabscene="active"] [data-itemid="${key}"] textarea`) as HTMLTextAreaElement;
      const cs = getComputedStyle(el);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const r = el.getBoundingClientRect();
      const left = r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
      const x = left + (ctx.measureText(el.value.slice(0, a)).width + ctx.measureText(el.value.slice(0, b)).width) / 2;
      return { x, y: r.top + parseFloat(cs.paddingTop) + parseFloat(cs.lineHeight) / 2 };
    },
    { key: id, a: from, b: to },
  );
}

/** The x of the middle of the characters [from, to) of an item's title at rest (its text node). */
async function restCharX(page: Page, id: string, from: number, to: number): Promise<Point> {
  return page.evaluate(
    ({ key, a, b }) => {
      const host = [...document.querySelectorAll(`[data-tabscene="active"] [data-calpage="current"] [data-itemid="${key}"]`)].find((e) => (e as HTMLElement).offsetParent !== null)!;
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node && !(node.textContent ?? '').startsWith('Datenanalyse')) node = walker.nextNode();
      const range = document.createRange();
      range.setStart(node!, a);
      range.setEnd(node!, b);
      const r = range.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    { key: id, a: from, b: to },
  );
}

/** The day body's scroll element: top edge and scroll offset; and an item's rectangle. */
async function gridState(page: Page, id: string): Promise<{ top: number; scroll: number; item: { x: number; y: number; w: number; h: number } }> {
  return page.evaluate(
    ({ cur, key }) => {
      const pages = document.querySelectorAll(cur);
      let v = pages[pages.length - 1] as HTMLElement | null;
      while (v && !/(auto|scroll)/.test(getComputedStyle(v).overflowY)) v = v.parentElement;
      const el = [...document.querySelectorAll(`${cur} [data-itemid="${key}"]`)].find((e) => (e as HTMLElement).offsetParent !== null)!;
      const r = el.getBoundingClientRect();
      return { top: v!.getBoundingClientRect().top, scroll: v!.scrollTop, item: { x: r.left, y: r.top, w: r.width, h: r.height } };
    },
    { cur: CUR, key: id },
  );
}

/** A point of the day body's free area (its click creates), clear of every item and of the card. */
async function freeGridPoint(page: Page): Promise<Point> {
  const p = await page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let v = pages[pages.length - 1] as HTMLElement | null;
    while (v && !/(auto|scroll)/.test(getComputedStyle(v).overflowY)) v = v.parentElement;
    const r = v!.getBoundingClientRect();
    const c = document.querySelector('[data-detailcard]')?.getBoundingClientRect();
    for (let y = r.top + 40; y < r.bottom - 40; y += 24) {
      for (let x = r.left + 80; x < r.right - 40; x += 30) {
        if (c && x > c.left - 40 && x < c.right + 40 && y > c.top - 40 && y < c.bottom + 40) continue;
        if ([-12, 0, 12].every((dy) => [-12, 0, 12].every((dx) => !!document.elementFromPoint(x + dx, y + dy)?.closest('[data-calfree]')))) return { x, y };
      }
    }
    return null;
  }, CUR);
  expect(p, 'eine freie Stelle im Raster').not.toBeNull();
  return p!;
}

test.describe('Kalender Maus: ein Klick wie im Board', { tag: ['@desktop', '@kalender'] }, () => {
  test('ein Klick auf Abschnitts-Kasterl, Ganztägig, Ablage-Chip und Block: gewählt, Karte offen, Cursor am Ende des Titels im Kasterl', async ({ page }) => {
    await scene(page);
    for (const id of ['kk-section', 'kk-allday', 'kk-tray']) {
      await clickItem(page, item$(page, id));
      await settledCard(page);
      await expectTitleOpenAtEnd(page, id);
    }
    await hours(page);
    await clickItem(page, item$(page, 'kk-block'));
    await settledCard(page);
    await expectTitleOpenAtEnd(page, 'kk-block');
    await expect(item$(page, 'kk-block')).toHaveAttribute('data-selected', 'true');
    // a click beside closes both, creates nothing and leaves no field open
    const count = await page.locator(`${CUR} [data-itemid]`).count();
    const free = await freeGridPoint(page);
    await page.mouse.click(free.x, free.y);
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await page.locator(`${CUR} [data-itemid]`).count(), 'kein neues Element').toBe(count);
    await expect(page.locator(`${SCENE} [data-itemid] textarea`)).toHaveCount(0);
  });

  // R13-KD3-B7 (requirement 5, KD3-E3): the card's reading title is no field – a click on it writes at the character. r14-gl4 (G-E9,
  // N372): it writes in the card itself, the item keeps showing the
  // text (before: the click wrote in the item, the card's title stepped aside)
  test('Lesetitel der Karte nach Esc: ein Klick schreibt in der Karte, der Cursor an der geklickten Stelle (± 1 Zeichen), das Kasterl zeigt den Text', async ({ page }) => {
    await scene(page);
    const id = 'kk-section';
    await clickItem(page, item$(page, id));
    await settledCard(page);
    await expectTitleOpenAtEnd(page, id);
    await page.keyboard.press('Escape');
    const title = card(page).locator('[data-cardtitle]');
    await expect(title, 'nach Esc steht der Titel als Lesetext in der Karte').toHaveText('Paket abholen');
    await expect(page.locator(`${SCENE} [data-itemid="${id}"] textarea`), 'das Kasterl schreibt nicht mehr').toHaveCount(0);
    // the middle of character 8 („Paket ab|holen“)
    const at = await title.evaluate((el) => {
      const r = document.createRange();
      r.setStart(el.firstChild!, 8);
      r.setEnd(el.firstChild!, 9);
      const b = r.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await focus(page)).inCard, { message: 'Fokus im Titel der Karte' }).toBe(true);
    const f = await focus(page);
    expect(f.tag).toBe('TEXTAREA');
    expect(f.start, 'kein markierter Text').toBe(f.end);
    expect(Math.abs(f.start - 8), `Cursor an der Klickstelle (${f.start})`).toBeLessThanOrEqual(1);
    await expect(card(page)).toHaveAttribute('data-detailcard', id);
    await expect(page.locator(`${SCENE} [data-itemid="${id}"] textarea`), 'das Kasterl schreibt nicht').toHaveCount(0);
    await page.keyboard.type('X');
    await expect(item$(page, id), 'das Kasterl zeigt jede Taste').toContainText('Paket abXholen');
    expect((await stored(page, id)).title, 'nichts gespeichert, solange geschrieben wird').toBe('Paket abholen');
  });

  test('zweiter Klick setzt den Cursor (± 1 Zeichen), Doppelklick markiert genau das Wort, Dreifachklick den Titel', async ({ page }) => {
    await scene(page);
    await hours(page);
    const title = 'Datenanalyse mit Anna';
    // a second click into the open title: the caret where it hit
    await clickItem(page, item$(page, 'kk-block'));
    await expectTitleOpenAtEnd(page, 'kk-block');
    const at = await fieldCharX(page, 'kk-block', 4, 5);
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => Math.abs((await focus(page)).start - 4.5), { message: 'Cursor an der Klickstelle' }).toBeLessThanOrEqual(1.5);
    const f = await focus(page);
    expect(f.start, 'ein Cursor, nichts markiert').toBe(f.end);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);

    // a double click on a block at rest: the word „mit“ marked, nothing else (the timed mouse keeps its rhythm, L-42)
    const word = await restCharX(page, 'kk-block', 13, 16);
    const mouse = await timedMouse(page);
    await mouse.click(word.x, word.y, 0);
    await mouse.click(word.x, word.y, 150, 2);
    await expect.poll(async () => {
      const g = await focus(page);
      return g.in === 'kk-block' ? g.value.slice(g.start, g.end) : `(${g.in})`;
    }).toBe('mit');
    // the third press marks the whole title
    await mouse.click(word.x, word.y, 300, 3);
    await expect.poll(async () => {
      const g = await focus(page);
      return g.value.slice(g.start, g.end);
    }).toBe(title);
    await mouse.detach();
  });

  test('Ziehen hat Vorrang: gewählt zieht ein Zug über den Text, schreibend ein Zug neben dem Text', async ({ page }) => {
    await scene(page);
    await hours(page);
    const blk = item$(page, 'kk-block');
    // selected (the title open, not writing): a pull over the text drags the block one hour down
    const p = await clickItem(page, blk);
    await expectTitleOpenAtEnd(page, 'kk-block');
    await mouseDrag(page, p, { x: p.x, y: p.y + 64 }, { steps: 8 });
    await expect(blk).toHaveAttribute('aria-label', /11:30–12:30/);
    await expect(page.locator(`${SCENE} [data-itemid="kk-block"] textarea`), 'das Heben speichert, nach dem Ablegen ist der Titel zu').toHaveCount(0);

    // writing (a character typed): a pull beside the text – in the block's lower half, below the title's line – drags it back
    await clickItem(page, blk);
    await expectTitleOpenAtEnd(page, 'kk-block');
    await page.keyboard.type('!');
    const b = await boxOf(blk);
    const beside = { x: b.x + b.width - 30, y: b.y + b.height - 12 };
    await mouseDrag(page, beside, { x: beside.x, y: beside.y - 64 }, { steps: 8 });
    await expect(blk).toHaveAttribute('aria-label', /^Datenanalyse mit Anna!.*10:30–11:30/);
  });

  // R13-KD3-B1: all four kinds, the abnahme's 4 px – a pull of 5 px lifts the item (it is the drag's source, 0.35); writing, a pull
  // over the text marks text and moves nothing, beside the text (right of its end) it lifts
  test('Zug ab 4 px über alle vier Arten: gewählt hebt er über dem Text; schreibend markiert er über dem Text und hebt daneben', async ({ page }) => {
    test.setTimeout(240_000);
    const kinds: { id: string; hours?: boolean }[] = [{ id: 'kk-section' }, { id: 'kk-allday' }, { id: 'kk-tray' }, { id: 'kk-block', hours: true }];
    for (const { id, hours: inHours } of kinds) {
      await scene(page);
      if (inHours) await hours(page);
      const before = await stored(page, id);
      // gewählt: 5 px over the text lift it; Esc cancels, nothing moved
      const p = await clickItem(page, item$(page, id));
      await expectTitleOpenAtEnd(page, id);
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      for (let i = 1; i <= 5; i++) await page.mouse.move(p.x + i, p.y);
      await expect.poll(() => opacityOf(page, id), { message: `${id}: 5 px über dem Text heben das Kasterl` }).toBeLessThan(0.5);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect.poll(() => opacityOf(page, id)).toBe(1);
      await closeAll(page);
      expect([(await stored(page, id)).date, (await stored(page, id)).timeRangeId], `${id}: abgebrochen, nichts verschoben`).toEqual([before.date, before.timeRangeId]);

      // writing (a character typed): a pull over the text from where the click hit it marks text and lifts nothing
      const a = await clickItem(page, item$(page, id));
      await expectTitleOpenAtEnd(page, id);
      await page.waitForTimeout(450); // beyond the double-tap window: the press below is a new one
      await page.keyboard.type('x');
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      for (let i = 1; i <= 16; i++) await page.mouse.move(a.x + 3 * i, a.y);
      expect(await opacityOf(page, id), `${id}: schreibend hebt ein Zug über dem Text nichts`).toBe(1);
      await page.mouse.up();
      await expect.poll(async () => { const f = await focus(page); return f.end - f.start; }, { message: `${id}: der Zug markiert Text` }).toBeGreaterThan(0);
      // beside the text (in the item's left padding, clear of the checkbox): 5 px lift it
      const box = await boxOf(item$(page, id));
      const q = { x: box.x + 5, y: a.y };
      await page.mouse.move(q.x, q.y);
      await page.mouse.down();
      for (let i = 1; i <= 5; i++) await page.mouse.move(q.x + i, q.y);
      await expect.poll(() => opacityOf(page, id), { message: `${id}: schreibend heben 5 px neben dem Text` }).toBeLessThan(0.5);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(card(page)).toHaveCount(0);
      expect((await stored(page, id)).date ?? null, `${id}: nichts verschoben`).toBe(before.date ?? null);
    }
  });

  test('Esc und Tasten: im Titel gehören die Tasten dem Text; nach Esc fragt Entf genau einmal, ← blättert, ein zweites Esc schließt die Karte', async ({ page }) => {
    await scene(page);
    await hours(page);
    const blk = item$(page, 'kk-block');
    // the caret in the title: ← moves it, the Rücktaste deletes a character – no question, no page
    await clickItem(page, blk);
    await expectTitleOpenAtEnd(page, 'kk-block');
    const title = (await focus(page)).value;
    await page.keyboard.press('ArrowLeft');
    expect((await focus(page)).start, '← bewegt den Cursor').toBe(title.length - 1);
    await page.keyboard.press('Backspace');
    expect((await focus(page)).value.length, 'die Rücktaste löscht ein Zeichen').toBe(title.length - 1);
    await expect(page.locator('[data-confirm="item"]')).toHaveCount(0);
    await expect(blk, 'die Seite steht').toBeVisible();
    // Esc ends the writing (the draft goes, BM-02): selected, the card open
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-itemid="kk-block"] textarea`)).toHaveCount(0);
    await expect(card(page)).toHaveAttribute('data-detailcard', 'kk-block');
    await expect(blk).toHaveAttribute('data-selected', 'true');
    await expect(blk).toHaveAttribute('aria-label', new RegExp(`^${title}`));
    // Entf asks exactly once; Esc cancels the question, the card stays
    await page.keyboard.press('Delete');
    await expect(page.locator('[data-confirm="item"]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-confirm="item"]')).toHaveCount(0);
    await expect(card(page)).toBeVisible();
    // the second Esc closes the card, nothing stays selected
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await expect(blk).toHaveAttribute('data-selected', 'false');
    // ← pages back after Esc (the calendar's key) – a new click, beyond the double-tap window of the first (350 ms)
    await page.waitForTimeout(450);
    await clickItem(page, blk);
    await expectTitleOpenAtEnd(page, 'kk-block');
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator(`${CUR} [data-itemid="kk-block"]`), '← blättert eine Seite zurück').toHaveCount(0);
  });
});

// Sammelrunde Los 1.0.2-D (R14-KR1-B4, N079): the wheel and a press on ‹ › close the card before an open
// field in it loses the focus – what was typed was lost. Every open field of the card, every way that closes it.
test.describe('Kalender Maus: ein offenes Feld der Detailkarte geht beim Blättern und Scrollen nicht verloren', { tag: ['@desktop', '@kalender'] }, () => {
  /** Free ground of the grid right of the items (Sunday), in the hour grid's middle. */
  async function freeGround(page: Page): Promise<Point> {
    const b = await boxOf(page.locator(CUR).last());
    return { x: b.x + b.width * 0.96, y: 640 };
  }
  const WAYS: { name: string; go: (page: Page) => Promise<void> }[] = [
    {
      name: 'senkrechtes Rad',
      go: async (page) => {
        const p = await freeGround(page);
        await page.mouse.move(p.x, p.y);
        await page.mouse.wheel(0, 120);
      },
    },
    {
      name: 'waagrechtes Rad',
      go: async (page) => {
        const p = await freeGround(page);
        await page.mouse.move(p.x, p.y);
        await page.mouse.wheel(120, 0);
      },
    },
    { name: '›', go: (page) => page.locator(SCENE).getByRole('button', { name: /^Woche vor/ }).first().click() },
    { name: '‹', go: (page) => page.locator(SCENE).getByRole('button', { name: /^Woche zurück/ }).first().click() },
  ];
  for (const way of WAYS) {
    test(`Kurznotiz, dann ${way.name}: gespeichert, einmal, auch nach dem Neuladen; Strg+Z nimmt sie zurück`, async ({ page }) => {
      await scene(page);
      await clickItem(page, item$(page, 'kk-other'));
      await settledCard(page);
      await card(page).getByText('Kurznotiz hinzufügen', { exact: true }).click();
      const note = card(page).getByRole('textbox', { name: 'Kurznotiz' });
      await expect(note).toBeFocused();
      await page.keyboard.type('Kapitel 3 lesen');
      expect((await stored(page, 'kk-other')).note).toBeUndefined();
      await way.go(page);
      await expect(card(page)).toHaveCount(0);
      await expect.poll(async () => (await stored(page, 'kk-other')).note, { message: 'in the database' }).toBe('Kapitel 3 lesen');
      await gotoReady(page, '/calendar');
      expect((await stored(page, 'kk-other')).note, 'after a reload').toBe('Kapitel 3 lesen');
      // one undo entry – nothing was written twice
      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await stored(page, 'kk-other')).note).toBeUndefined();
    });
  }

  test('Esc in der Kurznotiz speichert und liest, danach schreibt das Schließen nichts ein zweites Mal', async ({ page }) => {
    await scene(page);
    await clickItem(page, item$(page, 'kk-other'));
    await settledCard(page);
    await card(page).getByText('Kurznotiz hinzufügen', { exact: true }).click();
    await page.keyboard.type('einmal');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await stored(page, 'kk-other')).note).toBe('einmal');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await stored(page, 'kk-other')).note).toBeUndefined();
    await WAYS[1].go(page);
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect((await stored(page, 'kk-other')).note, 'taken back stays taken back').toBeUndefined();
  });

  test('„+ Kategorie“ mit Namen, dann Rad: angelegt und gewählt wie beim Klick daneben; leer legt nichts an', async ({ page }) => {
    await scene(page, { labeled: true });
    await clickItem(page, item$(page, 'kl-sec'));
    await settledCard(page);
    // r14-kg2 (ME14, L-78 nach N319): the card's categories are KG1's chips – „+“ named „Neue Kategorie“
    await card(page).getByRole('button', { name: 'Neue Kategorie' }).click();
    await WAYS[1].go(page);
    await expect(card(page)).toHaveCount(0);
    expect((await stored(page, 'kl-sec')).labelId, 'nothing typed, nothing made').toBe('kk-lab');
    await page.keyboard.press('t');
    await standsStill(page, 'kl-sec'); // the week glides back: a click before would meet the place the item has just left
    await clickItem(page, item$(page, 'kl-sec'));
    await settledCard(page);
    await card(page).getByRole('button', { name: 'Neue Kategorie' }).click();
    await expect(page.getByLabel('Name der neuen Kategorie', { exact: true }).filter({ visible: true })).toBeFocused();
    await page.keyboard.type('Verein');
    await WAYS[0].go(page);
    await expect(card(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, 'kl-sec')).labelId, { message: 'the new one is chosen' }).not.toBe('kk-lab');
    expect((await stored(page, 'kl-sec')).labelId).toBeTruthy();
  });

  test('der Titel im Element, dann ›: gespeichert (wie vorher)', async ({ page }) => {
    await scene(page);
    await clickItem(page, item$(page, 'kk-other'));
    await expectTitleOpenAtEnd(page, 'kk-other');
    await page.keyboard.type(' heute');
    await WAYS[2].go(page);
    await expect.poll(async () => (await stored(page, 'kk-other')).title).toBe('Lesekreis heute');
  });
});

test.describe('Kalender Maus: die Karte ändert Art, Wann, Spalte · Fach und Kategorie', { tag: ['@desktop', '@kalender'] }, () => {
  test('Kopf mit „Aufgabe · Termin“ statt „Als Termin“; Tag, Bereich, ganztägig, Spalte, Fach und Kategorie je ein Rückgängig-Eintrag; Spalte A → B → A setzt die Kategorie wieder', async ({ page }) => {
    await scene(page, { labeled: true });
    const id = 'kl-sec';
    await clickItem(page, item$(page, id));
    await settledCard(page);
    const c = card(page);
    await expect(c.locator('[data-kindswitch]')).toHaveCount(1);
    // r14-bf (P07): the switch and „Details“ 32 px high on one line, 8 px apart, the left edge the content's
    const [sw, details, body] = [await boxOf(c.locator('[data-kindswitch]')), await boxOf(c.getByRole('button', { name: 'Details', exact: true })), await boxOf(c.locator('[data-cardbody]'))];
    expect([Math.round(sw.height), Math.round(details.height)], 'one height').toEqual([32, 32]);
    expect(Math.abs(sw.y - details.y), 'one line').toBeLessThanOrEqual(0.5);
    expect(Math.abs(details.x - (sw.x + sw.width) - 8), '8 px apart').toBeLessThanOrEqual(0.5);
    expect(Math.abs(sw.x - body.x), 'the content’s left edge').toBeLessThanOrEqual(0.5);
    await expect(c.getByRole('button', { name: /^Als (Termin|Aufgabe)$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(c).toBeVisible();
    const undo = async (key: string, back: unknown) => {
      await page.keyboard.press('Control+z');
      await expect.poll(async () => (await stored(page, id))[key] ?? null, { message: `${key}: ein Rückgängig gibt es zurück` }).toBe(back);
    };

    // the kind: Termin, one undo entry
    await c.locator('[data-kindswitch]').getByRole('button', { name: 'Termin', exact: true }).click();
    await expect.poll(async () => (await stored(page, id)).kind).toBe('event');
    await undo('kind', null);

    // the day: the date picker in „week or day“, Tuesday – the range stays
    await c.getByRole('button', { name: /^Tag oder Woche: Donnerstag/ }).click();
    const picker = page.getByRole('dialog', { name: 'Tag oder Woche wählen' });
    await expect(picker).toBeVisible();
    await picker.locator('[data-dpcell="2026-10-06"]').click();
    await expect.poll(async () => (await stored(page, id)).date).toBe('2026-10-06');
    expect((await stored(page, id)).timeRangeId, 'der Bereich bleibt').toBe('tr-vormittag');
    await expect(card(page), 'die Karte bleibt am Kasterl').toHaveAttribute('data-detailcard', id);
    const moved = await boxOf(item$(page, id));
    const cb = await boxOf(card(page));
    expect(Math.abs(cb.x - moved.x) < 1 || Math.abs(cb.x - (moved.x + moved.width + 4)) < 1 || Math.abs(cb.x + cb.width + 4 - moved.x) < 1, 'die Karte folgt dem Kasterl an den neuen Tag').toBe(true);
    await undo('date', '2026-10-08');

    // the stage: another range, then „Ganztägig“; the menu names each range whole beside its short span (R13-KD3-B6)
    await c.getByRole('button', { name: /^Zeit: Vormittag/ }).click();
    const afternoon = page.getByRole('menuitemradio', { name: /^Nachmittagsschicht/ });
    await expect(afternoon).toContainText('13–17');
    for (const name of ['Vormittag', 'Nachmittagsschicht', 'Abendaktivität']) {
      const label = page.getByRole('menu', { name: 'Zeit' }).getByText(name, { exact: true });
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${name}: ganz, nicht gekürzt`).toBe(true);
    }
    await afternoon.click();
    await expect.poll(async () => (await stored(page, id)).timeRangeId).toBe('tr-nachmittag');
    await undo('timeRangeId', 'tr-vormittag');
    await c.getByRole('button', { name: /^Zeit: Vormittag/ }).click();
    await page.getByRole('menuitemradio', { name: /^Ganztägig/ }).click();
    await expect.poll(async () => (await stored(page, id)).timeRangeId ?? null).toBe(null);
    expect((await stored(page, id)).date).toBe('2026-10-08');
    await undo('timeRangeId', 'tr-vormittag');

    // the compartment: „Draußen“ in the Sport column – r14-kg2 (ME14, L-78 nach N319): the chip „Spalte“ names the column only, the
    // compartment has its row „Fach“ (KG1's chips); the column's list keeps its compartments (the list of today)
    await c.getByRole('button', { name: /^Spalte: Sport/ }).click();
    await page.getByRole('menuitemradio', { name: /^Draußen/ }).click();
    await expect.poll(async () => (await stored(page, id)).slotId).toBe('kk-draussen');
    await expect(c.getByRole('button', { name: 'Fach: Draußen' })).toHaveAttribute('aria-pressed', 'true');
    await undo('slotId', null);
    await c.getByRole('button', { name: 'Fach: Drinnen' }).click();
    await expect.poll(async () => (await stored(page, id)).slotId).toBe('kk-drinnen');
    await undo('slotId', null);

    // the label: „Ohne“, one undo entry
    await c.getByRole('button', { name: 'Kategorie: Ohne' }).click();
    await expect.poll(async () => (await stored(page, id)).labelId ?? null).toBe(null);
    await undo('labelId', 'kk-lab');

    // the column: Sport → Medizin → Sport – the label stays stored, hides in Medizin and shows again back in Sport
    await c.getByRole('button', { name: /^Spalte: Sport/ }).click();
    await page.getByRole('menuitemradio', { name: /^Medizin/ }).click();
    await expect.poll(async () => (await stored(page, id)).columnId).toBe('col-2');
    expect((await stored(page, id)).labelId, 'die Kategorie bleibt gespeichert').toBe('kk-lab');
    await expect(item$(page, id).locator('[data-label]'), 'in Medizin nicht gezeigt').toHaveCount(0);
    await expect(c.getByRole('button', { name: 'Kategorie: Ausdauer' })).toHaveCount(0);
    await undo('columnId', 'col-3');
    await c.getByRole('button', { name: /^Spalte: Sport/ }).click();
    await page.getByRole('menuitemradio', { name: /^Medizin/ }).click();
    await expect.poll(async () => (await stored(page, id)).columnId).toBe('col-2');
    await c.getByRole('button', { name: /^Spalte: Medizin/ }).click();
    await page.getByRole('menuitemradio', { name: /^Sport/ }).click();
    await expect.poll(async () => (await stored(page, id)).columnId).toBe('col-3');
    await expect(item$(page, id).locator('[data-label="kk-lab"]'), 'zurück in Sport: die Kategorie wieder gezeigt').toBeVisible();
    await expect(c.getByRole('button', { name: 'Kategorie: Ausdauer' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Kategorie im Kasterl: der Name klein in Abschnitt, Ganztägig, Ablage und im Rasterblock ab zwei Zeilen, das Zeichen im 30-min-Block; gezeichnete Höhe = compactItemSize (± 1 px)', async ({ page }) => {
    await scene(page, { labeled: true });
    // compact: one title line (26) and the label's line (16); the name „Ausdauer“ visible
    for (const id of ['kl-sec', 'kl-all', 'kl-tray']) {
      const tag = item$(page, id).locator('[data-label="kk-lab"]');
      await expect(tag, `${id}: die Kategorie im Kasterl`).toBeVisible();
      await expect(tag, `${id}: mit Namen`).toContainText('Ausdauer');
    }
    for (const id of ['kl-sec', 'kl-all']) expect(Math.abs((await boxOf(item$(page, id))).height - 42), `${id}: Höhe 26 + 16`).toBeLessThanOrEqual(1);
    await expect(item$(page, 'kl-sec')).toHaveAttribute('aria-label', /Kategorie Ausdauer.*Sport/);
    await expect(item$(page, 'kl-tray')).toHaveAttribute('aria-label', /Kategorie Ausdauer, Ablage/);
    await hours(page, 'kl-grid');
    // a grid block of 90 minutes (two title lines): at 1440 the time line has no room for the name – it takes a line of its own
    // below the time, inside the block (never cut to „A…“)
    const grid = item$(page, 'kl-grid');
    await expect(grid.locator('[data-label="kk-lab"]')).toContainText('Ausdauer');
    const time = await grid.getByText('16:00–17:30').evaluate((el) => el.getBoundingClientRect().bottom);
    const tag = await grid.locator('[data-label="kk-lab"]').evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    const gb = await boxOf(grid);
    expect(tag.top, 'unter der Uhrzeit').toBeGreaterThanOrEqual(time - 1);
    expect(tag.bottom, 'im Block').toBeLessThanOrEqual(gb.y + gb.height + 0.5);
    // R13-KD3-B4: a 30-min block (one row „Titel 16:00“) has no line for the name – the symbol at the row's end (KV-14, as before KD3)
    const short = item$(page, 'kl-short');
    const sign = short.locator('[data-label="kk-lab"]');
    await expect(sign, 'das Zeichen im 30-min-Block').toBeVisible();
    await expect(sign, 'ohne Namen').toHaveText('');
    const sb = await boxOf(short);
    const signBox = await boxOf(sign);
    expect(signBox.x + signBox.width, 'im Block').toBeLessThanOrEqual(sb.x + sb.width + 0.5);
    expect(signBox.y + signBox.height, 'im Block').toBeLessThanOrEqual(sb.y + sb.height + 0.5);
  });
});

test.describe('Kalender Maus: die Karte folgt dem Blatt, kein Render der Tagesspalten', { tag: ['@desktop', '@kalender'] }, () => {
  test('ein langer Titel im 30-min-Block steht ganz im Blatt, die Karte darunter; sie folgt jeder neuen Zeile ohne eigenen Render und bleibt auf ihrer Seite', async ({ page }) => {
    await installRenderCounter(page, ['DetailCard', 'CardTitle', 'Body', 'AllDay', 'Calendar']);
    // Nachbesserung r14-kl (R14-KL-G1; L-78): the whole card – its sections and the title it gets back – chooses its place; at 900 px
    // it no longer fits below the long sheet and stands beside it. A taller window keeps this case „below, following the sheet“
    await scene(page, { height: 1400 });
    await hours(page);
    // 120 characters in a 30-min block: the sheet shows them all, the card stands below the sheet
    await clickItem(page, item$(page, 'kk-long'));
    const c = await settledCard(page);
    expect(c.side).toBe('below');
    const sheet = page.locator(`${SCENE} [data-itemid="kk-long"] [data-blockedit]`);
    const field = page.locator(`${SCENE} [data-itemid="kk-long"] textarea`);
    await expect(field).toHaveValue(LONG_TITLE);
    expect(await field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), 'der ganze Titel lesbar, nichts abgeschnitten').toBe(true);
    const s = await boxOf(sheet);
    const blockBox = await boxOf(item$(page, 'kk-long'));
    expect(s.height, 'das Blatt wächst über den Block hinaus').toBeGreaterThan(blockBox.height + 16);
    expect(Math.abs(c.y - (s.y + s.height + 4)), 'die Karte unter dem Blatt (4 px)').toBeLessThanOrEqual(1);
    expect(Math.abs(c.x - blockBox.x), 'links bündig').toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);

    // a short title typed longer line by line: the card follows every new line, keeps its side, renders no more
    await clickItem(page, item$(page, 'kk-kurz'));
    const open = await settledCard(page);
    const shortSheet = page.locator(`${SCENE} [data-itemid="kk-kurz"] [data-blockedit]`);
    await startRenderCount(page);
    const heights = new Set<number>();
    for (const word of ' und dann noch der lange Rest des Satzes für die zweite und dritte Zeile im Blatt'.split(/(?= )/)) {
      await page.keyboard.type(word);
      const sb = await boxOf(shortSheet);
      heights.add(Math.round(sb.height));
      const cb = await boxOf(card(page));
      expect(Math.abs(cb.y - (sb.y + sb.height + 4)), `die Karte am Blatt (Blatt ${sb.height} px)`).toBeLessThanOrEqual(1);
      expect(await card(page).getAttribute('data-side'), 'die Seite bleibt').toBe(open.side);
    }
    expect(heights.size, 'das Blatt wuchs über mehrere Zeilen').toBeGreaterThanOrEqual(3);
    const typing = await readRenderCount(page);
    expect(typing.DetailCard, 'die Karte rendert beim Schreiben nicht (höchstens 1 je Zeile)').toBe(0);
    expect(typing.Body + typing.AllDay + typing.Calendar, 'keine Tagesspalte, kein Kalender').toBe(0);
    // Gegenfall im selben Fenster: Esc beendet das Schreiben, der Lesetitel kommt zurück (CardTitle rendert)
    await page.keyboard.press('Escape');
    await expect(card(page).locator('[data-cardtitle]')).toBeVisible();
    expect((await readRenderCount(page)).CardTitle, 'Gegenfall: der Lesetitel rendert').toBeGreaterThan(0);
    await expect(card(page)).toBeVisible();
  });

  test('Karte auf und wechseln über alle vier Arten: 0 Renders der Tagesspalten und des Kalenders, das Raster steht (Gegenfall: neues Element)', async ({ page }) => {
    await installRenderCounter(page, ['Body', 'AllDay', 'Calendar', 'DetailCardLayer']);
    await scene(page);
    const rest = await gridState(page, 'kk-other');
    await startRenderCount(page);
    for (const id of ['kk-section', 'kk-allday', 'kk-tray', 'kk-other']) {
      await clickItem(page, item$(page, id));
      await expect(card(page)).toHaveAttribute('data-detailcard', id);
      await expect.poll(async () => (await focus(page)).in).toBe(id);
      const now = await gridState(page, 'kk-other');
      expect(Math.abs(now.top - rest.top) + Math.abs(now.scroll - rest.scroll) + Math.abs(now.item.y - rest.item.y) + Math.abs(now.item.x - rest.item.x), `${id}: Raster 0 px`).toBeLessThanOrEqual(0.5);
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    const ranges = await readRenderCount(page);
    expect(ranges.DetailCardLayer, 'die Ebene der Karte rendert (Gegenfall im selben Fenster)').toBeGreaterThan(0);
    expect(ranges.Body, 'kein Tageskörper').toBe(0);
    expect(ranges.AllDay, 'keine Ganztägig-Zelle').toBe(0);
    expect(ranges.Calendar, 'der Kalender rendert nicht').toBe(0);

    // the hour grid: a block, another, closed – the grid stays where it is (R13-KD3-B2). r14-kl (requirement 5, N224 question 9):
    // the card carries the sections „Wiederholen“ and „Aktionen“ now and reaches down over Thursday 15:00 from Wednesday 10:30 –
    // the lower block first, then the upper one (before: kk-block, then kk-other; L-78)
    await hours(page);
    const hourRest = await gridState(page, 'kk-kurz');
    await startRenderCount(page);
    for (const id of ['kk-other', 'kk-block']) {
      await clickItem(page, item$(page, id));
      await expect(card(page)).toHaveAttribute('data-detailcard', id);
      await expect.poll(async () => (await focus(page)).in).toBe(id);
      const now = await gridState(page, 'kk-kurz');
      expect(Math.abs(now.top - hourRest.top) + Math.abs(now.scroll - hourRest.scroll) + Math.abs(now.item.y - hourRest.item.y) + Math.abs(now.item.x - hourRest.item.x), `${id}: Stundenraster 0 px`).toBeLessThanOrEqual(0.5);
    }
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    const grid = await readRenderCount(page);
    expect(grid.DetailCardLayer).toBeGreaterThan(0);
    expect(grid.Body + grid.AllDay + grid.Calendar, 'Stundenraster: keine Tagesspalte, kein Kalender').toBe(0);
    // Gegenfall: a new item renders its day column (r14-al2, E51; L-78 with N283: the click chooses, „Termin“ creates)
    await startRenderCount(page);
    const free = await freeGridPoint(page);
    await anlegenAmOrt(page, free);
    await expect(page.locator(`${CUR} [data-itemid] textarea`).first()).toBeVisible();
    expect((await readRenderCount(page)).Body, 'ein neues Element rendert seinen Tageskörper').toBeGreaterThan(0);
  });
});

// r14-bf (P07): the card's head at the touch – the switch's track (38 px in its 44-px target) and „Details“ beside it equally high
test.describe('Kalender iPad (Touch): der Kopf der Detailkarte', { tag: ['@ipad', '@kalender'] }, () => {
  test('Umschalter und „Details“ gleich hoch, 8 px auseinander, linke Kante wie der Inhalt; beide volle 44-px-Ziele', async ({ page }) => {
    await scene(page, { width: 1180, height: 820 });
    await item$(page, 'kk-section').first().tap();
    const c = card(page);
    await expect(c).toBeVisible();
    const head = await c.evaluate((el) => {
      const box = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const details = [...el.querySelectorAll('[role="button"]')].find((e) => e.textContent === 'Details')!;
      return { track: box(el.querySelector('[data-kindswitch] [data-segmented]')!), face: box(details.firstElementChild!), hit: box(details), body: box(el.querySelector('[data-cardbody]')!) };
    });
    expect(Math.abs(head.track.h - head.face.h), 'one height').toBeLessThanOrEqual(0.5);
    expect(Math.abs(head.track.y - head.face.y), 'one line').toBeLessThanOrEqual(0.5);
    expect(Math.abs(head.face.x - (head.track.x + head.track.w) - 8), '8 px apart').toBeLessThanOrEqual(0.5);
    expect(Math.abs(head.track.x - head.body.x), 'the content’s left edge').toBeLessThanOrEqual(0.5);
    await expectTouchZiel(c.getByRole('button', { name: 'Details', exact: true }), 44, { name: 'Details' });
    await expectLesbar(c.getByText('Details', { exact: true }), { name: 'Details' });
  });
});

// KD-E4 B (V461): at 820 px with a finger the first tap does what the mouse's click does, as on the board; a timed block shows its
// grips with it (requirements 2 and 4). The native iPad: Handtest. R14-GF6-G1 (N214-5
// before: R13-KD3-B3 let the sheet reach out over the neighbouring days – it covered the whole Monday): the
// iPad's week upright (99-px days) cannot give a readable field, so the title is written in the card's head right below the block –
// the block stays in its column, nothing lies over the day before or after (this spec's old expectations „über den Nachbartag“,
// L-78). The 3-day view gives the block room: there it writes in its sheet in its day, the end grip a circle on the time edge.
test.describe('Kalender iPad hoch (Touch): der erste Tipp schreibt wie im Board', { tag: ['@ipad', '@kalender'] }, () => {
  test('erster Tipp in der Woche: Karte offen, der Titel im Kopf der Karte (Cursor am Ende), Griffe am Uhrzeit-Block; der lange Titel ganz und lesbar (≥ 120 px), das Kasterl bleibt in seiner Spalte (N214-5)', async ({ page }) => {
    await scene(page, { width: 820, height: 1180 });
    await hours(page);
    const tap = async (id: string) => {
      const b = await boxOf(item$(page, id));
      await page.touchscreen.tap(b.x + Math.min(24, b.width / 3), b.y + Math.min(10, b.height / 2));
    };
    // the first tap: selected, the card open, the caret at the end of the title in the card's head (the compatibility mousedown
    // after the tap does not move it, L-41); its edge grips stand (bars – no sheet covers the edge); r14-ks (E22, L-78): no drag
    // grip any more – the block lifts by the hold at its body
    await tap('kk-block');
    await settledCard(page);
    await expectTitleOpenInCard(page, 'kk-block');
    await expect(item$(page, 'kk-block')).toHaveAttribute('data-selected', 'true');
    await expect(page.locator(`${CUR} [aria-label="Beginn ändern"][data-calhandle="shown"]`)).toHaveCount(1);
    await expect(page.locator(`${CUR} [aria-label="Ende ändern"][data-calhandle="shown"]`)).toHaveCount(1);
    await expect(item$(page, 'kk-block').locator('[aria-label="Ziehen"]')).toHaveCount(0);
    await expectInColumn(page, 'kk-block', await dayColumn(page, 'Mi 7'));
    // what is typed shows in the block at once (the draft's mirror), Enter saves it there
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Ben');
    await expect(item$(page, 'kk-block')).toContainText('Ben');
    // R14-GF6-B8: a tap on the own block mid-writing leaves the field writing in the card's head – no save, no new selection
    const titleBefore = (await stored(page, 'kk-block')).title;
    // a point of the block itself – its grips (start and end handle, 44-px targets on its edges) lie over most of a short block and
    // are their own controls
    const onBlock = await item$(page, 'kk-block').evaluate((el) => {
      const r = el.getBoundingClientRect();
      for (let y = r.top + 2; y < r.bottom - 1; y += 2) {
        for (let x = r.left + 4; x < r.right - 4; x += 4) {
          const hit = document.elementFromPoint(x, y);
          if (hit && el.contains(hit) && !hit.closest('[data-calhandle], [aria-label="Ziehen"]')) return { x, y };
        }
      }
      return null;
    });
    expect(onBlock, 'ein Punkt des Kasterl selbst').not.toBeNull();
    await page.touchscreen.tap(onBlock!.x, onBlock!.y);
    await page.waitForTimeout(300);
    const after = await focus(page);
    expect(after.inCard, 'nach dem Tipp aufs Kasterl: der Fokus bleibt im Titel der Karte').toBe(true);
    expect(after.value, 'der Entwurf bleibt im Feld').toBe('Ben');
    expect((await stored(page, 'kk-block')).title, 'nichts gespeichert (kein „Titel geändert“)').toBe(titleBefore);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stored(page, 'kk-block')).title).toBe('Ben');
    await expect(card(page).locator('[data-cardtitle="full"]'), 'nach Enter der Lesetitel').toBeVisible();

    // 120 characters in a 30-min block: all of it readable in the card's head (≥ 120 px, a few lines, no scroll)
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(450);
    await tap('kk-long');
    await settledCard(page);
    await expectTitleOpenInCard(page, 'kk-long');
    const field = card(page).locator('textarea');
    await expect(field).toHaveValue(LONG_TITLE);
    expect(await field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), 'der ganze Titel lesbar').toBe(true);
    const fieldBox = await boxOf(field);
    const lines = await field.evaluate((el) => Math.round(el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)));
    expect(fieldBox.width, 'das Feld ist breit genug zum Lesen').toBeGreaterThanOrEqual(120);
    expect(lines, 'zwei Sätze in wenigen Zeilen').toBeLessThanOrEqual(6);
    const wed = await dayColumn(page, 'Mi 7');
    await expectInColumn(page, 'kk-long', wed);
    // the day before shows its own items: the point left of Wednesday belongs to Tuesday, not to kk-long
    const blockBox = await boxOf(item$(page, 'kk-long'));
    const before = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? null, { x: wed.left - 12, y: blockBox.y + 8 });
    expect(before, 'im Vortag liegt nichts vom neuen Titel').not.toBe('kk-long');
    const placed = await settledCard(page);
    if (placed.side === 'below') expect(placed.y, 'die Karte unter dem Kasterl').toBeGreaterThanOrEqual(blockBox.y + blockBox.height);

    // Thursday: the same – the block and its checkbox stay in Thursday's column (r14-ks: no grip any more)
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(450);
    await tap('kk-other');
    await settledCard(page);
    await expectTitleOpenInCard(page, 'kk-other');
    const thuDay = await dayColumn(page, 'Do 8');
    await expectInColumn(page, 'kk-other', thuDay);
    await expect(item$(page, 'kk-other').locator('[aria-label="Ziehen"]')).toHaveCount(0);
    const thuBlock = await boxOf(item$(page, 'kk-other'));
    expect(thuBlock.x + thuBlock.width, 'der Block im Donnerstag').toBeLessThanOrEqual(thuDay.right + 0.5);
  });

  // R14-GF6-G1 with the 3-day view: the day gives the block room – the title writes in its sheet inside the day, the end grip a circle
  // on the time edge (± 1 px, its target ≥ 44 px, never over the text); R14-GF6-G4: the card below keeps 12 px from the circle
  test('3 Tage: der Titel schreibt im Blatt in seinem Tag, der Kreis auf der Zeitkante (Ziel ≥ 44 px); die Karte darunter 12 px vom Kreis (R14-GF6-G4)', async ({ page }) => {
    await scene(page, { width: 820, height: 1180 });
    await hours(page);
    await page.locator(SCENE).getByRole('button', { name: '3 Tage', exact: true }).tap();
    // r14-ka2 (E15, L-78): three days at 820 keep 176 px beside the tray – the bar stands beside them now; shut here, the days keep
    // the 258 px of the case
    await page.waitForTimeout(300);
    const fold = page.locator(SCENE).getByRole('button', { name: 'Ablage einklappen', exact: true }).filter({ visible: true });
    if ((await fold.count()) > 0) {
      await fold.first().tap();
      await expect(page.locator(`${SCENE} [data-calside="open"]`)).toHaveCount(0);
      await page.waitForTimeout(450);
    }
    // the 3 days start today (Friday 9): one page back shows Tuesday to Thursday
    await page.locator(SCENE).getByRole('button', { name: / zurück$/ }).first().tap();
    await expect(item$(page, 'kk-block')).toBeVisible();
    await page.waitForTimeout(600);
    const b = await boxOf(item$(page, 'kk-block'));
    await page.touchscreen.tap(b.x + Math.min(24, b.width / 3), b.y + Math.min(10, b.height / 2));
    await settledCard(page);
    await expectTitleOpenAtEnd(page, 'kk-block');
    const sheet = await boxOf(item$(page, 'kk-block').locator('[data-blockedit]'));
    await expectSheetInDay(page, sheet, await dayColumn(page, 'Mi 7'));
    const field = await boxOf(item$(page, 'kk-block').locator('textarea'));
    expect(field.width, 'das Feld ≥ 120 px').toBeGreaterThanOrEqual(120);
    const handle = page.locator(`${CUR} [aria-label="Ende ändern"][data-calhandle="dot"]`);
    const zone = await boxOf(handle);
    const dot = await handle.locator('div').first().evaluate((el) => { const r = el.getBoundingClientRect(); return { y: r.top + r.height / 2, x: r.left, right: r.right }; });
    expect(Math.abs(dot.y - (b.y + b.height)), 'der Kreis liegt auf der Zeitkante').toBeLessThanOrEqual(1);
    expect(dot.x, 'der Kreis verdeckt keinen Text').toBeGreaterThanOrEqual(field.x + field.width - 0.5);
    expect(zone.height, 'Ziel ≥ 44 px').toBeGreaterThanOrEqual(44);
    const placed = await settledCard(page);
    if (placed.side === 'below') expect(placed.y - dot.y, 'die Karte 12 px unter dem Kreis').toBeGreaterThanOrEqual(12 - 0.5);
  });

  // R13-KD3-B8: a straight drag at the grip of the item whose title is open keeps the day (the offset between the press and the
  // block holds for the whole drag: ghost and target follow the finger's travel); the time moves with the finger. Before: Friday
  // 12:00 – the sheet reached out to the right and its grip stood over Friday. R14-GF6-G1: the title writes in the card's head, the
  // grip stays in the block, in Thursday (the old expectation „Griff über dem Freitag“, L-78).
  // r14-ks (E22, L-78): held at the block's body (no grip any more)
  test('R13-KD3-B8: Donnerstag, erster Tipp, am Block gehalten senkrecht 60 px – der Tag bleibt, die Zeit wandert mit', async ({ page }) => {
    await scene(page, { width: 820, height: 1180 });
    await hours(page);
    const thu = await boxOf(item$(page, 'kk-other'));
    await page.touchscreen.tap(thu.x + Math.min(24, thu.width / 3), thu.y + Math.min(10, thu.height / 2));
    await settledCard(page);
    const from = await holdPointOf(item$(page, 'kk-other'));
    expect(from.x, 'der Finger im Donnerstag').toBeLessThanOrEqual(thu.x + thu.width);
    let label = '';
    await touchDrag(page, from, { x: from.x, y: from.y + 60 }, {
      steps: 15,
      hold: true,
      during: async () => {
        await page.waitForTimeout(250);
        label = (await page.locator('[data-dragghost]').first().textContent()) ?? '';
      },
    });
    await page.waitForTimeout(800);
    expect(label, 'der Geist nennt den Donnerstag').toContain('Do 8.');
    const after = await stored(page, 'kk-other');
    expect(after.date, 'der Tag bleibt').toBe('2026-10-08');
    const min = (hhmm: unknown) => Number(String(hhmm).slice(0, 2)) * 60 + Number(String(hhmm).slice(3, 5));
    const moved = min(after.start) - 15 * 60;
    expect(moved, `die Zeit wandert mit dem Finger (${String(after.start)})`).toBeGreaterThanOrEqual(30);
    expect(moved).toBeLessThanOrEqual(90);
    expect(min(after.end) - min(after.start), 'die Dauer bleibt').toBe(60);
  });
});

/** The day column of a day head („Mi 7“) on the current page: its left and right edge. */
async function dayColumn(page: Page, label: string): Promise<{ left: number; right: number }> {
  const b = await boxOf(page.locator(`${CUR} [aria-label^="${label}"]`).first());
  return { left: b.x, right: b.x + b.width };
}

/** The open title's sheet stays between the edges of its day column (± 0.5 px), and the day before shows no sheet. */
async function expectSheetInDay(page: Page, sheet: { x: number; y: number; width: number }, day: { left: number; right: number }): Promise<void> {
  expect(sheet.x, 'das Blatt beginnt in seiner Tagesspalte').toBeGreaterThanOrEqual(day.left - 0.5);
  expect(sheet.x + sheet.width, 'das Blatt endet in seiner Tagesspalte').toBeLessThanOrEqual(day.right + 0.5);
  const before = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-blockedit]'), { x: day.left - 8, y: sheet.y + 8 });
  expect(before, 'im Vortag liegt kein Blatt').toBe(false);
}

// r14-gf6 (Auftrag runde14-1.0.1 GF6 requirement 1; N214-5,
// pictures 1 and 7: on his iPad across, the week, the sheet of the item being written reached 33 pt into the day before – the old
// rule wanted 160 px for the title, the day held 131): nothing of the item being written lies over the day before – a new item in
// a time range (picture 1), an item of a range tapped (picture 7), a 30-min block of the hour grid. R14-GF6-B1/B5: the web's grip
// column (44 px) leaves the title less than 120 px in Robin's 1366 across – there it is written in the card's head, the block stays
// in its column (natively the iPad 13 has no grip column: 131 px, its sheet stays in the day – Vitest sheetInDay, Handtest H-133).
test.describe('Kalender iPad quer (Touch, Robins Format 1366 × 1024): nichts im Vortag', { tag: ['@ipad', '@kalender'] }, () => {
  // r14-ka1 (E12; L-78, R14-KA1-B2): with the strip of 44 px a day of the week is 189 px wide at 1366 – beside the web's grip column
  // the sheet gives the title its 120 px, so the title is written in the block's sheet inside its own day (titleWritePlace `sheet`;
  // before E12 the day gave 131 px and the title was written in the card's head). Nothing lies over the day before (N214-5).
  test('N214-5: ein neues Element im Zeitbereich (Bild 1) und ein getipptes (Bild 7) – der Titel im Blatt in seinem Tag, das Kasterl in seiner Spalte', async ({ page }) => {
    await scene(page, { width: 1366, height: 1024 });
    // r14-ka2 (E15, L-78): at 1366 × 1024 the tray stands beside now (153 px a day) – shut here, so the week keeps the 189 px of
    // the case (the window rule 1,45 : 1 had kept the bar away before)
    const fold = page.locator(SCENE).getByRole('button', { name: 'Ablage einklappen', exact: true }).filter({ visible: true });
    if ((await fold.count()) > 0) {
      await fold.first().tap();
      await expect(page.locator(`${SCENE} [data-calside="open"]`)).toHaveCount(0);
      await page.waitForTimeout(450);
    }
    // picture 1: a tap into the free part of Tuesday's morning shows the preview, a tap on it creates – the title opens marked
    const tue = await dayColumn(page, 'Di 6');
    const section = await boxOf(page.locator(`${CUR} [aria-label="Vormittag"]`).first());
    let at: Point | null = null;
    for (let y = section.y + section.height - 8; y > section.y + 8 && !at; y -= 6) {
      const x = (tue.left + tue.right) / 2;
      if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) at = { x, y };
    }
    expect(at, 'eine freie Stelle im Vormittag am Dienstag').not.toBeNull();
    await page.touchscreen.tap(at!.x, at!.y);
    const preview = page.locator(`${SCENE} [data-createspot]`);
    await expect(preview).toBeVisible();
    // r14-al2 (E51; L-78 with N283): the ghost's „Aufgabe“ creates (before: a tap on the preview)
    const pb = await boxOf(geistArt(page, 'task'));
    await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await settledCard(page);
    const freshId = (await card(page).getAttribute('data-detailcard')) ?? '';
    const field = item$(page, freshId).locator('textarea');
    await expect(field, 'der Titel des Neuen im Blatt am Kasterl, bereit').toBeFocused();
    await expect(field).toHaveValue('Neue Aufgabe');
    expect(await field.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd]), 'ganz markiert').toEqual([0, 'Neue Aufgabe'.length]);
    await expect(card(page).locator('textarea, input'), 'die Karte hat kein Titelfeld').toHaveCount(0);
    await expectSheetInDay(page, await boxOf(item$(page, freshId).locator('[data-blockedit]')), tue);
    expect((await boxOf(field)).width, 'der Titel hat Platz zum Lesen').toBeGreaterThanOrEqual(120);
    // typing shows in the block, Enter ends the title – the reading title comes back in the card (the checkbox may step aside while
    // the sheet writes, freeCheck r14-gf6; the card's head variant kept it – it comes back with the title ended)
    await page.keyboard.type('Hausverwaltung anrufen');
    await expect(item$(page, freshId)).toContainText('Hausverwaltung');
    await page.keyboard.press('Enter');
    await expect(card(page).locator('[data-cardtitle="full"]')).toHaveText('Hausverwaltung anrufen');
    // the title ended: the block in its column with its checkbox, no sheet left
    await expectInColumn(page, freshId, tue);
    await expect(page.locator(`${CUR} [data-checkhost="${freshId}"]`)).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(card(page)).toHaveCount(0);
    await page.waitForTimeout(450);

    // picture 7: an item of a range tapped on Thursday – the first tap writes, in the block's sheet inside Thursday; the item stays there
    const ib = await boxOf(item$(page, 'kk-section'));
    await page.touchscreen.tap(ib.x + Math.min(24, ib.width / 3), ib.y + Math.min(10, ib.height / 2));
    await settledCard(page);
    await expectTitleOpenAtEnd(page, 'kk-section');
    const thu = await dayColumn(page, 'Do 8');
    await expectSheetInDay(page, await boxOf(item$(page, 'kk-section').locator('[data-blockedit]')), thu);
    const kb = await boxOf(item$(page, 'kk-section'));
    expect(kb.x, 'kk-section: beginnt im Donnerstag').toBeGreaterThanOrEqual(thu.left - 0.5);
    expect(kb.x + kb.width, 'kk-section: endet im Donnerstag').toBeLessThanOrEqual(thu.right + 0.5);
  });

  // r14-gf6 (requirement 5, Robin's picture 5: „+ Aufgabe · Nachmittagsschicht“ stood on while an item was dragged to Friday): the
  // preview goes when a drag begins and does not come back during it (natively the lift holds it away, holdCreateSpot – Jest
  // calendarNative.test.tsx; the web discards it at the press)
  test('Bild 5: die Vorschau „+ Aufgabe …“ verschwindet, sobald ein Zug beginnt, und bleibt während des Zugs weg', async ({ page }) => {
    await scene(page, { width: 1366, height: 1024 });
    const tue = await dayColumn(page, 'Di 6');
    const section = await boxOf(page.locator(`${CUR} [aria-label="Nachmittagsschicht"]`).first());
    let at: Point | null = null;
    for (let y = section.y + section.height - 8; y > section.y + 8 && !at; y -= 6) {
      const x = (tue.left + tue.right) / 2;
      if (await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y })) at = { x, y };
    }
    expect(at).not.toBeNull();
    await page.touchscreen.tap(at!.x, at!.y);
    const preview = page.locator(`${SCENE} [data-createspot]`);
    await expect(preview).toBeVisible();
    await page.waitForTimeout(750);
    // r14-ks (E22, L-78): the block held at its body (no grip any more)
    const from = await holdPointOf(item$(page, 'kk-section'));
    let during = -1;
    let ghost = 0;
    await touchDrag(page, from, { x: from.x + 180, y: from.y - 120 }, {
      steps: 20,
      hold: true,
      during: async () => {
        await page.waitForTimeout(200);
        during = await preview.count();
        ghost = await page.locator('[data-dragghost]').count();
      },
    });
    expect(ghost, 'der Zug läuft (Geist)').toBeGreaterThan(0);
    expect(during, 'keine Vorschau während des Zugs').toBe(0);
    await page.waitForTimeout(800);
    await expect(preview, 'auch nach dem Ablegen keine Vorschau').toHaveCount(0);
  });

  test('N214-5: der 30-min-Block im Stundenraster – das Kasterl bleibt im Mittwoch, der lange Titel ganz im Kopf der Karte, kein Griff (R14-GF6-B5, r14-ks)', async ({ page }) => {
    await scene(page, { width: 1366, height: 1024 });
    await hours(page);
    const b = await boxOf(item$(page, 'kk-long'));
    await page.touchscreen.tap(b.x + Math.min(24, b.width / 3), b.y + Math.min(10, b.height / 2));
    await settledCard(page);
    await expectTitleOpenInCard(page, 'kk-long');
    const field = card(page).locator('textarea');
    await expect(field).toHaveValue(LONG_TITLE);
    expect(await field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), 'der ganze Titel lesbar').toBe(true);
    await expectInColumn(page, 'kk-long', await dayColumn(page, 'Mi 7'));
    // R14-GF6-B5 (overturned by r14-ks, E22, L-78): no grip any more while the title is written (before it kept its 44 px)
    await expect(item$(page, 'kk-long').locator('[aria-label="Ziehen"]')).toHaveCount(0);
    // its end grip stands on the time edge as a bar (no sheet covers it), its target ≥ 44 px
    const zone = await boxOf(page.locator(`${CUR} [aria-label="Ende ändern"][data-calhandle="shown"]`));
    expect(zone.height).toBeGreaterThanOrEqual(44);
  });
});
