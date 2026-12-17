// Holding on the title at the touch (Paket r14-gl2, Los 1.1-GL; G-E2, V651; N214-3
//). The text keeps a press only while the title writes – at the
// touch as with the mouse. A card just tapped (its title open, nothing typed yet) lifts by a hold on its title text too and lands
// in the neighbour column; afterwards any other card lifts as well (no hang). The four situations of the iPad probe (ziehen-ipad.cjs,
// r26): free, after a tap, beside the text, another card tapped before. Text loss (requirement 4): the details' title saves before
// the tapped card's title opens; first keys (requirement 5): typed right after the tap on a block with the details open, none is
// lost. Timed sequences over CDP touch: the finger holds until the ghost shows (holdUntilLifted, L-42).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdUntilLifted, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const FRIDAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const FIELD = 'textarea[aria-label="Titel bearbeiten"]';

const row = (id: string, columnId: string, title: string, sortKey: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [
  row('gl-a', 'col-1', 'Zahnarzt anrufen', 'a1'),
  row('gl-b', 'col-1', 'Steuer machen', 'a2'),
  // the target cell lies a week lower: a finger near the board's top edge would scroll it
  row('gl-c', 'col-2', 'Einkauf', 'a1', { week: '2026-W42' }),
  row('gl-d', 'col-2', 'Post holen', 'a2', { week: '2026-W42' }),
  row('gl-e', 'col-3', 'Konzept', 'a1'),
  row('gl-block', 'col-3', 'Friseur', 'a2', { date: FRIDAY, start: '08:00', end: '10:00' }),
];

/** Only the elements of this file, in the current week (KW 41), and the view at `path`. */
async function scene(page: Page, path: string): Promise<void> {
  await gotoReady(page, `${path}?seed=42&weeks=2&cols=4&perCell=3`);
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
    ITEMS,
  );
  await gotoReady(page, path);
}

interface Stored {
  title: string;
  columnId: string;
  date?: string;
  start?: string;
}
async function stored(page: Page, id: string): Promise<Stored | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<Stored | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').get(key);
          g.onsuccess = () => {
            db.close();
            const r = g.result as Stored | undefined;
            resolve(r && { title: r.title, columnId: r.columnId, date: r.date, start: r.start });
          };
        };
      }),
    id,
  );
}

const elementOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
const fieldOf = (page: Page, id: string): Locator => elementOf(page, id).locator(FIELD);
const ghostShown = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0));
const ghostGone = (page: Page) => expect.poll(() => ghostShown(page), { message: 'the ghost has landed', timeout: 5000 }).toBe(false);

/**
 * A point on the title text of `id`: on the first word of its first line – of the open field (the field's first line), else of the
 * text the card draws (the smallest element holding the title).
 */
async function onTitleText(page: Page, id: string): Promise<Point> {
  const f = fieldOf(page, id);
  if (await f.count()) {
    const b = await boxOf(f);
    const lh = await f.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    return { x: b.x + 10, y: b.y + lh * 0.6 };
  }
  const p = await elementOf(page, id).evaluate((card) => {
    const title = (card.getAttribute('aria-label') ?? '').split(',')[0];
    let best: DOMRect | null = null;
    for (const el of card.querySelectorAll<HTMLElement>('*')) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && (el.textContent ?? '').replace(/[­​]/g, '') === title && (!best || r.width * r.height < best.width * best.height)) best = r;
    }
    return best && { x: best.left + 10, y: best.top + Math.min(best.height / 2, 9) };
  });
  expect(p, `the title text of ${id}`).toBeTruthy();
  return p!;
}

/** A point inside the card, right of its (short) title text and left of its checkbox, on the title's line. */
async function besideTitle(page: Page, id: string): Promise<Point> {
  const f = fieldOf(page, id);
  const b = await boxOf(f);
  const at = await f.evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    const cs = getComputedStyle(ta);
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = `${cs.fontSize} ${cs.fontFamily}`;
    return { end: c.measureText(ta.value).width, lh: parseFloat(cs.lineHeight) };
  });
  const p = { x: b.x + at.end + 16, y: b.y + at.lh * 0.8 };
  expect(b.x + b.width - p.x, 'the point lies inside the field').toBeGreaterThan(2);
  return p;
}

/**
 * One finger over CDP: holds at `from` until the ghost shows (at most 4 s), moves to `target` in 24 steps of 16 ms, lets go. Did it
 * lift? `target` is asked after the lift. A target right of the window (upright, the details beside the board leave one column in
 * view): the finger goes to the right edge first, the board scrolls until the target stands in view, then the finger goes there.
 */
async function holdDrag(page: Page, from: Point, target: Point | (() => Promise<Point>)): Promise<boolean> {
  const cdp = await page.context().newCDPSession(page);
  const steps = 24;
  let at = from;
  const moveTo = async (to: Point, n: number) => {
    const start = at;
    for (let i = 1; i <= n; i++) {
      at = { x: start.x + ((to.x - start.x) * i) / n, y: start.y + ((to.y - start.y) * i) / n };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
      await page.waitForTimeout(16);
    }
  };
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    const lifted = await holdUntilLifted(page, 4000);
    if (lifted) {
      await page.waitForTimeout(400);
      const ask = () => (typeof target === 'function' ? target() : Promise.resolve(target));
      let to = await ask();
      const width = page.viewportSize()!.width;
      if (to.x > width - 60) {
        await moveTo({ x: width - 10, y: to.y }, steps);
        const t0 = Date.now();
        while (to.x > width - 240 && Date.now() - t0 < 6000) {
          await page.waitForTimeout(30);
          to = await ask();
        }
        // out of the edge at once (the board stops), then onto the target where it stands now
        await moveTo(to, 3);
        await page.waitForTimeout(300);
        to = await ask();
      }
      await moveTo(to, steps);
    }
    await page.waitForTimeout(200);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return lifted;
  } finally {
    await cdp.detach();
  }
}

/** Taps the card (its title opens and is only selected: nothing typed). */
async function tapOpen(page: Page, id: string): Promise<Locator> {
  await elementOf(page, id).tap({ position: { x: 10, y: 10 } });
  const f = fieldOf(page, id);
  await expect(f).toBeFocused();
  // the details open beside the board, the board glides to its new width
  await page.waitForTimeout(700);
  return f;
}

/**
 * Where a card held `grab` px right of its left edge is dropped onto „Einkauf“ (column 2, KW 42): the ghost then covers that card
 * (it hangs at the finger as it was held) – never the cell's delete strip, which opens below the cards of the finger's cell.
 */
async function intoColumn2(page: Page, grab: number): Promise<Point> {
  const b = await boxOf(elementOf(page, 'gl-c'));
  return { x: b.x + grab, y: b.y + b.height / 2 };
}

type Lage = 'frei' | 'nachTipp' | 'daneben' | 'anderes';
const LAGEN: readonly Lage[] = ['frei', 'nachTipp', 'daneben', 'anderes'];
const LAGE_TEXT: Record<Lage, string> = {
  frei: 'nichts gewählt, Halten auf dem Titeltext',
  nachTipp: 'angetippt, Halten auf dem Titeltext',
  daneben: 'angetippt, Halten neben dem Text',
  anderes: 'ein anderes Kasterl angetippt, Halten auf dem Titeltext',
};

/**
 * One situation: the card „Zahnarzt anrufen“ (column 1) is held and dragged into column 2; then „Steuer machen“ follows it. The
 * other card tapped before („anderes“) stands in the same column: one of another column may push column 1 out of view beside
 * the details.
 */
async function situation(page: Page, lage: Lage): Promise<void> {
  await scene(page, '/');
  if (lage === 'nachTipp' || lage === 'daneben') await tapOpen(page, 'gl-a');
  if (lage === 'anderes') await tapOpen(page, 'gl-b');
  let from: Point;
  if (lage === 'daneben') from = await besideTitle(page, 'gl-a');
  else from = await onTitleText(page, 'gl-a');
  if (lage === 'nachTipp') {
    // G-E2 (V651): a still surface lies over the selected title, the finger does not reach the text field
    const over = await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.getAttribute('data-besidetext'), from);
    expect(over, 'the still surface over the selected title').toBe('text');
  }
  const grab = from.x - (await boxOf(elementOf(page, 'gl-a'))).x;
  expect(await holdDrag(page, from, () => intoColumn2(page, grab)), `${LAGE_TEXT[lage]}: lifted`).toBe(true);
  await ghostGone(page);
  await expect.poll(async () => (await stored(page, 'gl-a'))?.columnId, { message: `${LAGE_TEXT[lage]}: landed in column 2` }).toBe('col-2');
  expect((await stored(page, 'gl-a'))?.title, 'nothing typed, the title as it was').toBe('Zahnarzt anrufen');
  await expect(fieldOf(page, 'gl-a'), 'its title field went with the lift').toHaveCount(0);
  // the menu a release in place would open is none here (the finger moved); a second card lifts and lands as well
  await page.waitForTimeout(300);
  // upright beside the details the board scrolled to column 2: column 1 comes back into view first
  await elementOf(page, 'gl-b').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const next = await onTitleText(page, 'gl-b');
  const grabNext = next.x - (await boxOf(elementOf(page, 'gl-b'))).x;
  expect(await holdDrag(page, next, () => intoColumn2(page, grabNext)), 'then another card lifts').toBe(true);
  await ghostGone(page);
  await expect.poll(async () => (await stored(page, 'gl-b'))?.columnId, { message: 'and lands in column 2' }).toBe('col-2');
}

test.describe('Halten auf dem Titel: Wochenboard, iPad hoch (G-E2)', { tag: ['@ipad', '@board'] }, () => {
  for (const lage of LAGEN)
    test(`${LAGE_TEXT[lage]}: das Kasterl hebt und landet in der Nachbarspalte; danach hebt ein zweites`, async ({ page }) => {
      await situation(page, lage);
    });

  // R14-GL2-B4: before only Jest checked the menu; the web cases pressed Esc without looking
  test('angetippt: Halten auf dem Titeltext und am Ort loslassen öffnet das Element-Menü; nichts bewegt, nichts getippt', async ({ page }) => {
    await scene(page, '/');
    await tapOpen(page, 'gl-a');
    const from = await onTitleText(page, 'gl-a');
    // one finger over CDP: down, held until the ghost shows, up at once where it went down
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      expect(await holdUntilLifted(page, 4000), 'held on the title text: lifted').toBe(true);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await ghostGone(page);
    await expect(page.getByRole('menu').filter({ visible: true }), 'released in place: the element menu (E26)').toHaveCount(1);
    await page.keyboard.press('Escape');
    expect(await stored(page, 'gl-a'), 'nothing moved, nothing typed').toMatchObject({ columnId: 'col-1', title: 'Zahnarzt anrufen' });
  });

  test('angetippt: ein Tipp auf den Titeltext setzt den Cursor dorthin und schreibt; dann hebt Halten im Text nicht mehr', async ({ page }) => {
    await scene(page, '/');
    const f = await tapOpen(page, 'gl-a');
    expect(await f.evaluate((el) => (el as HTMLTextAreaElement).selectionStart), 'opened with the caret at the end').toBe('Zahnarzt anrufen'.length);
    const b = await boxOf(f);
    const lh = await f.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    // on „Zahnarzt“, a little into the word: the caret goes into the first word, not to the end
    await page.touchscreen.tap(b.x + 20, b.y + lh * 0.6);
    await page.waitForTimeout(300);
    await expect(f).toBeFocused();
    const at = await f.evaluate((el) => (el as HTMLTextAreaElement).selectionStart);
    expect(at, 'the caret where the finger hit').toBeGreaterThan(0);
    expect(at).toBeLessThan('Zahnarzt'.length);
    // it writes now: the text keeps the hold (Lupe, Markieren), and a typed character goes where the caret stands
    expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.tagName, { x: b.x + 20, y: b.y + lh * 0.6 }), 'the field takes the finger now').toBe('TEXTAREA');
    await page.keyboard.type('#');
    await f.press('Enter');
    await expect.poll(async () => (await stored(page, 'gl-a'))?.title).toBe(`${'Zahnarzt anrufen'.slice(0, at)}#${'Zahnarzt anrufen'.slice(at)}`);
  });
});

test.describe('Halten auf dem Titel: Wochenboard, iPad quer 1180 (G-E2)', { tag: ['@ipad', '@board'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  for (const lage of LAGEN)
    test(`quer, ${LAGE_TEXT[lage]}: das Kasterl hebt und landet in der Nachbarspalte; danach hebt ein zweites`, async ({ page }) => {
      await situation(page, lage);
    });
});

// ------------------------------------------------------------------------------------------------------------ phone

const PHONE_PAGE = `[data-mpage="${W41}"]`;
/** A phone card by its title (the cards carry no item id at the touch). */
const phoneCard = (page: Page, title: string): Locator => page.locator(`${PHONE_PAGE} [role="button"][aria-label^="${title},"]`).filter({ visible: true }).first();

/** On the phone card's title text, or (`beside`) right of it, left of the checkbox. */
async function phonePoint(page: Page, title: string, beside = false): Promise<Point> {
  const card = phoneCard(page, title);
  await card.scrollIntoViewIfNeeded();
  const p = await card.evaluate(
    (el, a) => {
      let best: DOMRect | null = null;
      for (const e of el.querySelectorAll<HTMLElement>('*')) {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && (e.textContent ?? '').replace(/[­​]/g, '') === a.title && (!best || r.width * r.height < best.width * best.height)) best = r;
      }
      if (!best) return null;
      const c = document.createElement('canvas').getContext('2d')!;
      const cs = getComputedStyle(el.querySelector('[dir="auto"]') ?? el);
      c.font = `${cs.fontSize} ${cs.fontFamily}`;
      const end = best.left + c.measureText(a.title).width;
      return { x: a.beside ? end + 20 : best.left + 10, y: best.top + Math.min(best.height / 2, 9) };
    },
    { title, beside },
  );
  expect(p, `a point on the card „${title}“`).toBeTruthy();
  return p!;
}

/** Below the head of the phone's second section („Medizin“): a drop there recategorises the card. */
async function intoSection2(page: Page): Promise<Point> {
  const head = page.locator(`${PHONE_PAGE} [role="button"][aria-label^="Medizin,"]`).filter({ visible: true }).first();
  const b = await boxOf(head);
  return { x: 200, y: b.y + b.height + 24 };
}

/** The phone: a tap opens the details as a page – back on the board the card is as before (nothing selected in it). */
async function tapAndBack(page: Page, title: string): Promise<void> {
  await phoneCard(page, title).tap();
  await expect.poll(() => page.url(), { message: 'the details open as a page' }).toContain('/item/');
  await page.goBack();
  await expect(phoneCard(page, title)).toBeVisible();
  await page.waitForTimeout(600);
}

test.describe('Halten auf dem Titel: Handy (G-E2)', { tag: ['@mobile', '@handy'] }, () => {
  for (const lage of LAGEN)
    test(`Handy, ${LAGE_TEXT[lage]}: das Kasterl hebt und landet im nächsten Abschnitt; danach hebt ein zweites`, async ({ page }) => {
      await scene(page, '/');
      if (lage === 'nachTipp' || lage === 'daneben') await tapAndBack(page, 'Zahnarzt anrufen');
      if (lage === 'anderes') await tapAndBack(page, 'Steuer machen');
      const from = await phonePoint(page, 'Zahnarzt anrufen', lage === 'daneben');
      expect(await holdDrag(page, from, () => intoSection2(page)), `${LAGE_TEXT[lage]}: lifted`).toBe(true);
      await ghostGone(page);
      await expect.poll(async () => (await stored(page, 'gl-a'))?.columnId, { message: `${LAGE_TEXT[lage]}: in the next section` }).toBe('col-2');
      await page.waitForTimeout(300);
      expect(await holdDrag(page, await phonePoint(page, 'Steuer machen'), () => intoSection2(page)), 'then another card lifts').toBe(true);
      await ghostGone(page);
      await expect.poll(async () => (await stored(page, 'gl-b'))?.columnId, { message: 'and lands in the next section' }).toBe('col-2');
    });
});

/** The calendar with three days, at the hours. */
async function calendar(page: Page): Promise<void> {
  await scene(page, '/calendar');
  await page.locator(SCENE).getByRole('button', { name: '3 Tage' }).first().tap();
  await page.getByRole('button', { name: 'Stunden anzeigen' }).first().tap();
  await page.waitForTimeout(600);
}

test.describe('Halten auf dem Titel: Kalender, iPad (G-E2)', { tag: ['@ipad', '@kalender'] }, () => {
  test('Block antippen, auf seinem Titel halten und auf einen anderen Tag ziehen; danach hebt er wieder', async ({ page }) => {
    await calendar(page);
    const before = await stored(page, 'gl-block');
    const el = elementOf(page, 'gl-block');
    await el.scrollIntoViewIfNeeded();
    await el.tap({ position: { x: 12, y: 20 } });
    const f = fieldOf(page, 'gl-block');
    await expect(f).toBeFocused();
    await page.waitForTimeout(600);
    const from = await onTitleText(page, 'gl-block');
    const blk = await boxOf(el);
    expect(await holdDrag(page, from, { x: from.x + blk.width + 16, y: from.y + 10 }), 'held on the title of the tapped block: lifted').toBe(true);
    await ghostGone(page);
    await expect.poll(async () => (await stored(page, 'gl-block'))?.date, { message: 'on another day' }).not.toBe(before?.date);
    expect((await stored(page, 'gl-block'))?.title).toBe('Friseur');
    const moved = (await stored(page, 'gl-block'))?.date;
    // no hang: it lifts again and goes on to another day
    await page.waitForTimeout(300);
    const el2 = elementOf(page, 'gl-block');
    await el2.scrollIntoViewIfNeeded();
    const again = await onTitleText(page, 'gl-block');
    const b2 = await boxOf(el2);
    const back = again.x - b2.width - 16 > 80;
    expect(await holdDrag(page, again, { x: back ? again.x - b2.width - 16 : again.x + b2.width + 16, y: again.y }), 'then it lifts again').toBe(true);
    await ghostGone(page);
    await expect.poll(async () => (await stored(page, 'gl-block'))?.date, { message: 'and lands on another day again' }).not.toBe(moved);
  });

  // requirement 5 (r26 point 14, s3b): with the details open, the first keys typed right after the tap on the block went missing
  test('Details offen: Block antippen und sofort „AB“ tippen – der Titel endet auf „AB“', async ({ page }) => {
    await calendar(page);
    const el = elementOf(page, 'gl-block');
    await el.scrollIntoViewIfNeeded();
    await el.tap({ position: { x: 12, y: 20 } });
    await expect(fieldOf(page, 'gl-block')).toBeFocused();
    await page.waitForTimeout(600);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    const details = page.locator(SCENE).getByRole('button', { name: 'Details', exact: true }).first();
    await details.tap();
    const row = page.locator('[data-titlerow]').filter({ visible: true }).first();
    await expect(row, 'the details are open').toBeVisible();
    await page.waitForTimeout(800);
    // the details' title writes (its field has the focus) when the block is tapped – the case of the probe
    await row.tap({ position: { x: 30, y: 12 } });
    await page.waitForTimeout(500);
    await page.keyboard.press('End');
    await page.keyboard.type(' EF');
    await el.tap({ position: { x: 12, y: 20 } });
    await page.keyboard.type('AB');
    await page.waitForTimeout(800);
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stored(page, 'gl-block'))?.title, { message: 'nothing typed is lost' }).toBe('Friseur EFAB');
  });
});

/**
 * R14-GL2-B1 (requirement 5 in the calendar's default: the week at the sections, a narrow block): with the details open and their
 * title writing, a tap on the block and the keys typed right after it – every key reaches the title, none acts as an item command
 * (D marks done, the space lifts: keyboardCommand).
 */
async function firstKeysInWeek(page: Page, keys: string): Promise<void> {
  await scene(page, '/calendar');
  await page.waitForTimeout(600);
  const el = elementOf(page, 'gl-block');
  await el.scrollIntoViewIfNeeded();
  const at = async (): Promise<Point> => {
    const b = await boxOf(el);
    return { x: Math.min(12, b.width / 2), y: Math.min(12, b.height / 2) };
  };
  await el.tap({ position: await at() });
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await page.locator(SCENE).getByRole('button', { name: 'Details', exact: true }).first().tap();
  const row = page.locator('[data-titlerow]').filter({ visible: true }).first();
  await expect(row, 'the details are open').toBeVisible();
  await page.waitForTimeout(800);
  await row.tap({ position: { x: 30, y: 12 } });
  await page.waitForTimeout(500);
  await page.keyboard.press('End');
  await page.keyboard.type(' EF');
  await el.tap({ position: await at() });
  await page.keyboard.type(keys);
  await page.waitForTimeout(800);
  expect(await ghostShown(page), 'nothing lifted').toBe(false);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stored(page, 'gl-block'))?.title, { message: 'every key reached the title' }).toBe(`Friseur EF${keys}`);
  const done = await page.evaluate(
    (key) =>
      new Promise<unknown>((resolve) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => {
          const g = req.result.transaction('items').objectStore('items').get(key);
          g.onsuccess = () => {
            req.result.close();
            resolve((g.result as { doneAt?: number } | undefined)?.doneAt);
          };
        };
      }),
    'gl-block',
  );
  expect(done, 'not marked done').toBeUndefined();
  expect((await stored(page, 'gl-block'))?.date, 'not moved').toBe(FRIDAY);
}

test.describe('Erste Tasten: Kalender Woche, Zeitbereiche, Details offen, iPad hoch (R14-GL2-B1)', { tag: ['@ipad', '@kalender', '@details'] }, () => {
  test('Block antippen und sofort „CD“ tippen – der Titel endet auf „CD“', async ({ page }) => {
    await firstKeysInWeek(page, 'CD');
  });
  test('Block antippen und sofort „ CD“ tippen – der Titel endet auf „ CD“, nichts hebt', async ({ page }) => {
    await firstKeysInWeek(page, ' CD');
  });
});

test.describe('Erste Tasten: Kalender Woche, Zeitbereiche, Details offen, iPad quer 1180 (R14-GL2-B1)', { tag: ['@ipad', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  test('quer: Block antippen und sofort „CD“ tippen – der Titel endet auf „CD“', async ({ page }) => {
    await firstKeysInWeek(page, 'CD');
  });
  test('quer: Block antippen und sofort „ CD“ tippen – der Titel endet auf „ CD“, nichts hebt', async ({ page }) => {
    await firstKeysInWeek(page, ' CD');
  });
});

/** Requirement 4 (r26 point 14, s3c): the card's title, the details' title, the card's title again – every word is stored. */
async function noTextLoss(page: Page, touch: boolean): Promise<void> {
  await scene(page, '/');
  const press = async (l: Locator, at: Point) => (touch ? l.tap({ position: at }) : l.click({ position: at }));
  const card = elementOf(page, 'gl-e');
  await press(card, { x: 20, y: 12 });
  await expect(fieldOf(page, 'gl-e')).toBeFocused();
  await page.waitForTimeout(800);
  await page.keyboard.type(' AB');
  const row = page.locator('[data-titlerow]').filter({ visible: true }).first();
  await press(row, { x: 30, y: 12 });
  await page.waitForTimeout(800);
  await page.keyboard.press('End');
  await page.keyboard.type(' CD');
  await page.waitForTimeout(300);
  await press(card, { x: 20, y: 12 });
  await expect(fieldOf(page, 'gl-e')).toBeFocused();
  await page.waitForTimeout(800);
  await expect(fieldOf(page, 'gl-e'), 'the card shows what the details saved').toHaveValue('Konzept AB CD');
  await page.keyboard.press('End');
  await page.keyboard.type(' EF');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await stored(page, 'gl-e'))?.title, { message: 'every word is stored' }).toBe('Konzept AB CD EF');
}

test.describe('Kein Textverlust zwischen Kasterl und Details: iPad (Anforderung 4)', { tag: ['@ipad', '@board', '@details'] }, () => {
  test('Kasterl „ AB“, Details-Titel „ CD“, Kasterl „ EF“ – gespeichert ist „Konzept AB CD EF“', async ({ page }) => {
    await noTextLoss(page, true);
  });
});

test.describe('Kein Textverlust zwischen Kasterl und Details: Maus (Anforderung 4)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('Kasterl „ AB“, Details-Titel „ CD“, Kasterl „ EF“ – gespeichert ist „Konzept AB CD EF“', async ({ page }) => {
    await noTextLoss(page, false);
  });
});
