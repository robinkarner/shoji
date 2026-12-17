// Dragging an element whose title is open (Paket r14-tz, Auftrag runde14-1.0.2-teil-d Paket TZ; E56; N214-3
//). The title stands open in the element (board card,
// calendar block, tray chip): a hold at the touch – or a pull of 4 px with the mouse – beside the drawn text lines drags the element
// as without an open field; its text is taken over as an undo step of its own and the keyboard goes away. A hold or a pull on the
// text belongs to the text while it writes – r14-gl2 (G-E2, N214-3): only then; just opened (selected), a hold on the text
// lifts too (until then E56: at the touch the text kept it as soon as the title was open; the new cases: halten-auf-dem-titel.spec.ts).
// „Beside the text“ is tested INSIDE the field's box, right of a short line: a field that took the press
// and went away at the lift left the drag hanging (touch: the finger's events went with it; mouse: a quick pull lost its ghost).
// Timed sequences over CDP touch: the finger holds until the ghost shows (holdUntilLifted, L-42).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdUntilLifted, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const FRIDAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const FIELD = 'textarea[aria-label="Titel bearbeiten"]';

const row = (id: string, columnId: string, title: string, sortKey: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [
  row('tz-card', 'col-1', 'Zahnarzt', 'a1'),
  row('tz-day', 'col-2', 'Steuer', 'a2', { date: FRIDAY }),
  row('tz-block', 'col-3', 'Friseur', 'a3', { date: FRIDAY, start: '08:00', end: '10:00' }),
  row('tz-chip', 'col-1', 'Reifen', 'a4'),
  // holds the height of the board's week while a card is dragged out of it (the weeks below stay where they were)
  row('tz-hold', 'col-2', 'Einkauf', 'a5'),
  row('tz-hold-2', 'col-2', 'Post', 'a6'),
  // where a board card is dropped at the touch: the next week's cells
  row('tz-next-1', 'col-1', 'Miete', 'b1', { week: '2026-W42' }),
];

/** A short block with a long title (R14-TZ-B2): its sheet reaches out below it (in the morning: the detail card has room below it). */
const SHORT = row('tz-short', 'col-3', 'Unterlagen für den Steuerberater sammeln und kopieren', 'a7', { date: '2026-10-10', start: '09:00', end: '09:30' });

/** Only the elements of this file (and `extra`), in the current week (KW 41), and the view at `path`. */
async function scene(page: Page, path: string, extra: object[] = []): Promise<void> {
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
    [...ITEMS, ...extra],
  );
  await gotoReady(page, path);
}

interface Stored {
  title: string;
  columnId: string;
  week?: string;
  date?: string;
  start?: string;
  sortKey?: string;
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
            resolve(r && { title: r.title, columnId: r.columnId, week: r.week, date: r.date, start: r.start, sortKey: r.sortKey });
          };
        };
      }),
    id,
  );
}
const placeOf = (s: Stored | undefined) => s && `${s.columnId} ${s.week} ${s.date ?? ''} ${s.start ?? ''}`;

const elementOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
const fieldOf = (page: Page, id: string): Locator => elementOf(page, id).locator(FIELD);
const ghostShown = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0));
const ghostGone = (page: Page) => expect.poll(() => ghostShown(page), { message: 'the ghost has landed', timeout: 5000 }).toBe(false);

/** The field's box, and where its first line's text ends. */
async function lineOf(f: Locator): Promise<{ x: number; y: number; right: number; end: number; lineHeight: number }> {
  return f.evaluate((el) => {
    const ta = el as HTMLTextAreaElement;
    const cs = getComputedStyle(ta);
    const c = document.createElement('canvas').getContext('2d')!;
    c.font = `${cs.fontSize} ${cs.fontFamily}`;
    const r = ta.getBoundingClientRect();
    return { x: r.x, y: r.y, right: r.right, end: r.x + c.measureText(ta.value).width, lineHeight: parseFloat(cs.lineHeight) };
  });
}
/**
 * A point inside the field's box, 16 px right of its short line – clear of the checkbox, whose touch area reaches over the field's
 * end, and in the line's lower half (the grip on a chosen block's upper edge takes the first 14 px of the block).
 */
async function besideText(f: Locator): Promise<Point> {
  const l = await lineOf(f);
  const at = { x: l.end + 16, y: l.y + l.lineHeight * 0.8 };
  expect(l.right - at.x, 'the point lies inside the field').toBeGreaterThan(2);
  return at;
}
async function onText(f: Locator): Promise<Point> {
  const l = await lineOf(f);
  return { x: l.x + 8, y: l.y + l.lineHeight * 0.8 };
}

/** One finger over CDP: holds at `from` until the ghost shows (at most `maxMs`), then moves to `to` (`during` before it lets go). Did it lift? */
async function holdDrag(page: Page, from: Point, to: Point, opts: { maxMs?: number; steps?: number; during?: () => Promise<void> } = {}): Promise<boolean> {
  const cdp = await page.context().newCDPSession(page);
  const steps = opts.steps ?? 16;
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    const lifted = await holdUntilLifted(page, opts.maxMs ?? 4000);
    if (lifted)
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
        await page.waitForTimeout(16);
      }
    if (lifted && opts.during) await opts.during();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return lifted;
  } finally {
    await cdp.detach();
  }
}

/** One finger held still (at most `ms`) and let go: did anything lift meanwhile? */
const holdLifts = (page: Page, at: Point, ms = 700): Promise<boolean> => holdDrag(page, at, at, { maxMs: ms, steps: 0 });

/** The mouse pulls from `from` past 6 px (it lifts) and then jumps to `to` in `steps` moves without a pause – a quick flick. */
async function flick(page: Page, from: Point, to: Point, steps: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 6, from.y);
  await expect.poll(() => ghostShown(page), { message: 'the pull lifts' }).toBe(true);
  for (let i = 1; i <= steps; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  await page.mouse.up();
}

/** Opens the title in the board's card: one click or one tap (r14-et, N310, L-78; a second tap from r14-al1 until then, E40 (2)). */
async function openTitle(page: Page, id: string, touch: boolean): Promise<Locator> {
  const el = elementOf(page, id);
  const f = fieldOf(page, id);
  if (touch) await el.tap({ position: { x: 8, y: 8 } });
  else await el.click({ position: { x: 8, y: 8 } });
  await expect(f).toBeFocused();
  // the details open beside the board, the board glides to its new width
  await page.waitForTimeout(600);
  return f;
}

/** Types a character at the end of the open title: it writes now. */
async function write(page: Page, f: Locator): Promise<void> {
  await f.press('End');
  await page.keyboard.type('!');
}

/** The drag changed the element's place and took its text over; two steps back bring the place, then the text. */
async function expectMovedAndUndone(page: Page, id: string, title: string, before: Stored | undefined): Promise<void> {
  await ghostGone(page);
  await expect(page.locator(`${SCENE} ${FIELD}`), 'the writing has ended, no field left').toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement?.tagName), 'the keyboard is gone').not.toBe('TEXTAREA');
  await expect.poll(async () => (await stored(page, id))?.title, { message: 'the typed text is taken over' }).toBe(`${title}!`);
  await expect.poll(async () => placeOf(await stored(page, id)), { message: 'the element has moved' }).not.toBe(placeOf(before));
  await page.keyboard.press('Control+z');
  await expect.poll(async () => placeOf(await stored(page, id)), { message: 'one step back: the place' }).toBe(placeOf(before));
  expect((await stored(page, id))?.title, 'the text is a step of its own').toBe(`${title}!`);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await stored(page, id))?.title, { message: 'a second step back: the text' }).toBe(title);
}

test.describe('Ziehen beim Schreiben: Wochenboard, Finger (E56)', { tag: ['@ipad', '@board'] }, () => {
  test('Halten neben dem Text (im Feld) zieht das Kasterl, der Text ist übernommen; im Schreiben hebt Halten im Text nie', async ({ page }) => {
    await scene(page, '/');
    const before = await stored(page, 'tz-card');
    const f0 = await openTitle(page, 'tz-card', true);
    // r14-gl2 (G-E2, N214-3; until then E56: nothing lifted): right after the opening a hold on the text lifts – released in
    // place, the element's menu (E26); while writing nothing lifts there
    expect(await holdLifts(page, await onText(f0), 4000), 'held on the text of the just opened title').toBe(true);
    await ghostGone(page);
    // R14-GL2-B4: released in place, the element's menu shows (E26) – before only Jest checked it
    await expect(page.getByRole('menu').filter({ visible: true }), 'released in place: the element menu').toHaveCount(1);
    await page.keyboard.press('Escape');
    expect((await stored(page, 'tz-card'))?.title).toBe('Zahnarzt');
    const f = await openTitle(page, 'tz-card', true);
    await write(page, f);
    expect(await holdLifts(page, await onText(f)), 'held on the text while writing').toBe(false);
    await expect(f, 'the title still writes').toBeFocused();
    const from = await besideText(f);
    // the row of the finger's cell opens for its delete strip during the drag: the point lies below it on the next week's card
    const to = await boxOf(elementOf(page, 'tz-next-1'));
    expect(await holdDrag(page, from, { x: to.x + 60, y: to.y + 46 }), 'held beside the text: lifted').toBe(true);
    await expectMovedAndUndone(page, 'tz-card', 'Zahnarzt', before);
  });

  test('Polster und Meta-Zeile heben ebenso; ein schneller Zug verliert das Kasterl nicht', async ({ page }) => {
    await scene(page, '/');
    const f = await openTitle(page, 'tz-day', true);
    await write(page, f);
    const b = await boxOf(elementOf(page, 'tz-day'));
    // the meta line („heute“) under the title
    const meta = { x: b.x + 24, y: b.y + b.height - 14 };
    expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.textContent, meta), 'the point lies on the meta line').toContain('heute');
    expect(await holdLifts(page, meta, 4000), 'held on the meta line: lifted').toBe(true);
    await ghostGone(page);
    await expect.poll(async () => (await stored(page, 'tz-day'))?.title).toBe('Steuer!');
    // the padding under the meta line, in three quick moves
    const f2 = await openTitle(page, 'tz-day', true);
    await expect(f2).toBeFocused();
    const c = await boxOf(elementOf(page, 'tz-day'));
    // onto the next card of the cell: the ghost is at the finger after the quick moves, and the card is sorted after the release
    const next = await boxOf(elementOf(page, 'tz-hold-2'));
    const to = { x: next.x + 60, y: next.y + next.height / 2 };
    const key = async () => (await stored(page, 'tz-day'))?.sortKey;
    const sorted = await key();
    let ghost: { top: number; bottom: number } | undefined;
    expect(
      await holdDrag(page, { x: c.x + 60, y: c.y + c.height - 4 }, to, {
        steps: 3,
        during: async () => {
          await page.waitForTimeout(60);
          ghost = await page.evaluate(() => {
            const g = [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].find((x) => Number(getComputedStyle(x).opacity) > 0.01 && x.getBoundingClientRect().width > 0);
            const r = g?.getBoundingClientRect();
            return r && { top: r.top, bottom: r.bottom };
          });
        },
      }),
      'held on the padding: lifted',
    ).toBe(true);
    expect(ghost && ghost.top <= to.y && ghost.bottom >= to.y - 8, `the ghost (${JSON.stringify(ghost)}) is at the finger (${to.y})`).toBe(true);
    await ghostGone(page);
    await expect.poll(key, { message: 'sorted anew' }).not.toBe(sorted);
    expect((await stored(page, 'tz-day'))?.title).toBe('Steuer!');
  });

  test('Halten neben dem Text und Loslassen ohne Bewegung: im Schreiben nur der Text übernommen, kein Menü; sonst das Menü des Elements (E26)', async ({ page }) => {
    await scene(page, '/');
    const menu = page.getByRole('menu', { name: /^Element:/ });
    const f = await openTitle(page, 'tz-card', true);
    await write(page, f);
    expect(await holdLifts(page, await besideText(f), 4000)).toBe(true);
    await ghostGone(page);
    await expect.poll(async () => (await stored(page, 'tz-card'))?.title).toBe('Zahnarzt!');
    await expect(menu, 'it was being written: no menu').toHaveCount(0);
    // opened, but not written in: as for any element
    const g = await openTitle(page, 'tz-card', true);
    expect(await holdLifts(page, await besideText(g), 4000)).toBe(true);
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await ghostGone(page);
  });

  test('ein Tipp neben den Text ändert nichts: das Feld bleibt offen, der Cursor bleibt, es hebt nichts', async ({ page }) => {
    await scene(page, '/');
    const f = await openTitle(page, 'tz-card', true);
    await write(page, f);
    await f.press('Home');
    const at = await besideText(f);
    expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.hasAttribute('data-besidetext'), at), 'a still surface lies beside the text, not the field').toBe(true);
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(400);
    await expect(f).toBeFocused();
    expect(await f.evaluate((el) => (el as HTMLTextAreaElement).selectionStart)).toBe(0);
    expect(await ghostShown(page)).toBe(false);
    await f.press('Enter');
    await expect.poll(async () => (await stored(page, 'tz-card'))?.title).toBe('Zahnarzt!');
  });
});

test.describe('Ziehen beim Schreiben: Wochenboard, Maus (E56)', { tag: ['@desktop', '@board'] }, () => {
  // until r14-tz the lift took the field away under the pointer: a quick pull ended nowhere, its ghost stayed on the board
  for (const steps of [1, 12])
    test(`neben dem Text (im Feld) ziehen, in ${steps === 1 ? 'einem Sprung' : `${steps} Schritten`}: das Kasterl landet, der Text ist übernommen`, async ({ page }) => {
      await scene(page, '/');
      const before = await stored(page, 'tz-card');
      const f = await openTitle(page, 'tz-card', false);
      await write(page, f);
      const from = await besideText(f);
      const to = await boxOf(elementOf(page, 'tz-day'));
      await flick(page, from, { x: to.x + 60, y: to.y + 12 }, steps);
      await expectMovedAndUndone(page, 'tz-card', 'Zahnarzt', before);
    });

  test('gewählt, noch nicht geschrieben: ein schneller Zug über den Text zieht weiter das Kasterl (U-E8); im Schreiben markiert er', async ({ page }) => {
    await scene(page, '/');
    const before = await stored(page, 'tz-card');
    const f = await openTitle(page, 'tz-card', false);
    const to = await boxOf(elementOf(page, 'tz-day'));
    await flick(page, await onText(f), { x: to.x + 60, y: to.y + 12 }, 1);
    await ghostGone(page);
    await expect.poll(async () => placeOf(await stored(page, 'tz-card'))).not.toBe(placeOf(before));
    const g = await openTitle(page, 'tz-card', false);
    await write(page, g);
    const at = await onText(g);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(at.x + i * 5, at.y);
    expect(await ghostShown(page), 'a pull on the text lifts nothing').toBe(false);
    await page.mouse.up();
    expect(await g.evaluate((el) => (el as HTMLTextAreaElement).selectionEnd - (el as HTMLTextAreaElement).selectionStart), 'it marks text').toBeGreaterThan(2);
  });
});

/**
 * The mouse pulls from `from` until the element hangs at it, Esc takes the drag back, and the button is let go only after the ghost
 * is home again (R14-TZ-B1: until then the field went away under the pressed mouse, and the element was dead from then on).
 */
async function pullEscRelease(page: Page, id: string, from: Point): Promise<void> {
  const before = placeOf(await stored(page, id));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + i * 6, from.y + i * 5);
  await expect.poll(() => ghostShown(page), { message: 'the pull lifts' }).toBe(true);
  await page.keyboard.press('Escape');
  await ghostGone(page);
  await page.waitForTimeout(400);
  await page.mouse.up();
  await expect(fieldOf(page, id), 'no field left after the release').toHaveCount(0);
  expect(placeOf(await stored(page, id)), 'Esc took the drag back').toBe(before);
  // outside the double click's window
  await page.waitForTimeout(700);
}

/** A click opens the element's title and a pull lifts it – twice. */
async function expectAlive(page: Page, id: string): Promise<void> {
  const f = fieldOf(page, id);
  for (let n = 1; n <= 2; n++) {
    await elementOf(page, id).click({ position: { x: 12, y: 9 } });
    await expect(f, `click ${n} opens the title`).toBeFocused();
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await expect(f).toHaveCount(0);
    const b = await boxOf(elementOf(page, id));
    const at = { x: b.x + 24, y: b.y + Math.min(14, b.height / 2) };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(at.x + i * 4, at.y + i * 2);
    await expect.poll(() => ghostShown(page), { message: `pull ${n} lifts` }).toBe(true);
    await page.mouse.move(at.x, at.y);
    await page.mouse.up();
    await ghostGone(page);
    await page.waitForTimeout(700);
  }
}

test.describe('Ziehen beim Schreiben: Esc während des Zugs, Maus (R14-TZ-B1)', { tag: ['@desktop', '@board', '@kalender'] }, () => {
  for (const id of ['tz-card', 'tz-block', 'tz-chip'] as const)
    for (const written of [false, true])
      test(`${{ 'tz-card': 'Kasterl', 'tz-block': 'Block', 'tz-chip': 'Chip der Ablage' }[id]}, Titel ${written ? 'geschrieben' : 'nur offen'}: Taste erst nach Esc losgelassen – Klick und Zug gehen weiter`, async ({ page }) => {
        let f: Locator;
        if (id === 'tz-card') {
          await scene(page, '/');
          f = await openTitle(page, id, false);
        } else {
          await calendar(page, false, false);
          f = await writeInCalendar(page, id, false);
        }
        const title = (await stored(page, id))!.title;
        if (written) await write(page, f);
        await pullEscRelease(page, id, written ? await besideText(f) : await onText(f));
        // the lift had taken the text over (E56), Esc takes back only the drag
        expect((await stored(page, id))?.title).toBe(written ? `${title}!` : title);
        await expectAlive(page, id);
      });

  test('Kasterl: gleich nach dem Ablegen wieder gedrückt – der neu geöffnete Titel nimmt Text an und speichert ihn', async ({ page }) => {
    await scene(page, '/');
    const f = await openTitle(page, 'tz-card', false);
    await write(page, f);
    const from = await besideText(f);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + i * 5, from.y + i * 3);
    await expect.poll(() => ghostShown(page)).toBe(true);
    await page.mouse.move(from.x, from.y);
    await page.mouse.up();
    // pressed again while its ghost still springs home, let go after it has landed: a click, the title opens with a field of its own
    await page.mouse.down();
    await ghostGone(page);
    await page.mouse.up();
    await expect(f).toBeFocused();
    await f.press('End');
    await page.keyboard.type('?');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await stored(page, 'tz-card'))?.title).toBe('Zahnarzt!?');
  });
});

/** The calendar with three days (a day wide enough to write in), at the hours or in the ranges. */
async function calendar(page: Page, touch: boolean, hours: boolean, extra: object[] = []): Promise<void> {
  await scene(page, '/calendar', extra);
  if (touch) await page.locator(SCENE).getByRole('button', { name: '3 Tage' }).first().tap();
  if (hours) {
    const b = page.getByRole('button', { name: 'Stunden anzeigen' }).first();
    await (touch ? b.tap() : b.click());
  }
  await page.waitForTimeout(600);
}

/** Opens the title in the block or chip (one click or tap) and writes a character. */
async function writeInCalendar(page: Page, id: string, touch: boolean): Promise<Locator> {
  const el = elementOf(page, id);
  await el.scrollIntoViewIfNeeded();
  await (touch ? el.tap({ position: { x: 12, y: 20 } }) : el.click({ position: { x: 12, y: 14 } }));
  const f = fieldOf(page, id);
  await expect(f).toBeFocused();
  await page.waitForTimeout(600);
  return f;
}

test.describe('Ziehen beim Schreiben: Kalender, Finger (E56)', { tag: ['@ipad', '@kalender'] }, () => {
  for (const hours of [true, false])
    test(`Block ${hours ? 'in den Stunden' : 'im Zeitbereich'}: Halten neben dem Text zieht ihn, der Text ist übernommen; im Schreiben hebt Halten im Text nie`, async ({ page }) => {
      await calendar(page, true, hours);
      const before = await stored(page, 'tz-block');
      const f0 = await writeInCalendar(page, 'tz-block', true);
      // r14-gl2 (G-E2, N214-3; until then E56: nothing lifted): just opened, a hold on the text lifts – released in place,
      // the element's menu (E26)
      expect(await holdLifts(page, await onText(f0), 4000), 'held on the text of the just opened title').toBe(true);
      await ghostGone(page);
      // R14-GL2-B4: released in place, the element's menu shows (E26)
      await expect(page.getByRole('menu').filter({ visible: true }), 'released in place: the element menu').toHaveCount(1);
      await page.keyboard.press('Escape');
      expect(placeOf(await stored(page, 'tz-block'))).toBe(placeOf(before));
      const f = await writeInCalendar(page, 'tz-block', true);
      await write(page, f);
      expect(await holdLifts(page, await onText(f)), 'held on the text while writing').toBe(false);
      await expect(f, 'the title still writes').toBeFocused();
      const from = await besideText(f);
      expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.hasAttribute('data-besidetext'), from), 'a still surface lies beside the text').toBe(true);
      expect(await holdDrag(page, from, { x: from.x + 170, y: from.y + 20 }), 'held beside the text: lifted').toBe(true);
      await expectMovedAndUndone(page, 'tz-block', 'Friseur', before);
    });

  test('Chip der Ablage: Halten neben dem Text zieht ihn in den Kalender; Halten im Text hebt nie', async ({ page }) => {
    await calendar(page, true, false);
    const before = await stored(page, 'tz-chip');
    const f = await writeInCalendar(page, 'tz-chip', true);
    await write(page, f);
    expect(await holdLifts(page, await onText(f)), 'held on the text while writing').toBe(false);
    await expect(f, 'the title still writes').toBeFocused();
    const from = await besideText(f);
    const to = await boxOf(elementOf(page, 'tz-block'));
    expect(await holdDrag(page, from, { x: to.x + 30, y: to.y + 60 }, { steps: 24 }), 'held beside the text: lifted').toBe(true);
    await expectMovedAndUndone(page, 'tz-chip', 'Reifen', before);
  });

  // R14-GL2-B4: the chip just chosen (its title opened, nothing typed) – a hold on its title text lifts it (G-E2) and it lands
  test('Chip der Ablage gewählt: Halten auf dem Titeltext hebt ihn, er landet im Kalender; der Titel bleibt', async ({ page }) => {
    await calendar(page, true, false);
    const before = await stored(page, 'tz-chip');
    const f = await writeInCalendar(page, 'tz-chip', true);
    const to = await boxOf(elementOf(page, 'tz-block'));
    expect(await holdDrag(page, await onText(f), { x: to.x + 30, y: to.y + 60 }, { steps: 24 }), 'held on the text of the chosen chip: lifted').toBe(true);
    await ghostGone(page);
    await expect.poll(async () => placeOf(await stored(page, 'tz-chip')), { message: 'the chip has moved into the calendar' }).not.toBe(placeOf(before));
    expect((await stored(page, 'tz-chip'))?.title, 'nothing typed, the title as it was').toBe('Reifen');
  });
});

test.describe('Ziehen beim Schreiben: Kalender, Maus (E56)', { tag: ['@desktop', '@kalender'] }, () => {
  for (const id of ['tz-block', 'tz-chip'] as const)
    test(`${id === 'tz-block' ? 'Block' : 'Chip der Ablage'}: neben dem Text ziehen, in einem Sprung – er landet, der Text ist übernommen`, async ({ page }) => {
      await calendar(page, false, false);
      const before = await stored(page, id);
      const f = await writeInCalendar(page, id, false);
      await write(page, f);
      const from = await besideText(f);
      const to = await boxOf(elementOf(page, 'tz-block'));
      await flick(page, from, id === 'tz-block' ? { x: to.x - 100, y: to.y + 30 } : { x: to.x + 30, y: to.y + 60 }, 2);
      await expectMovedAndUndone(page, id, id === 'tz-block' ? 'Friseur' : 'Reifen', before);
    });
});

/** The open sheet of the short block: a point on its last drawn line and one in its bottom padding, both below the block's own box. */
async function overhangOf(page: Page): Promise<{ text: Point; padding: Point }> {
  const sheet = await boxOf(elementOf(page, 'tz-short').locator('[data-blockedit]'));
  const block = await boxOf(elementOf(page, 'tz-short'));
  const field = await boxOf(fieldOf(page, 'tz-short'));
  const at = { text: { x: field.x + 8, y: field.y + field.height - 8 }, padding: { x: sheet.x + 30, y: sheet.y + sheet.height - 4 } };
  expect(at.text.y, 'the last line lies below the block').toBeGreaterThan(block.y + block.height + 2);
  return at;
}

test.describe('Ziehen beim Schreiben: Blatt ragt über den kurzen Block hinaus, Maus (R14-TZ-B2)', { tag: ['@desktop', '@kalender'] }, () => {
  test('ein Zug unter dem Text, unterhalb des Blocks, zieht ihn; ein kleiner Zug lässt ihn, wo er ist; im Text markiert er', async ({ page }) => {
    await calendar(page, false, true, [SHORT]);
    const before = await stored(page, 'tz-short');
    const f = await writeInCalendar(page, 'tz-short', false);
    await write(page, f);
    const at = await overhangOf(page);
    await page.mouse.move(at.text.x, at.text.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(at.text.x + i * 5, at.text.y);
    expect(await ghostShown(page), 'a pull on the text lifts nothing').toBe(false);
    await page.mouse.up();
    // a few pixels: the target is hit in the block, not under the pointer below it
    await page.mouse.move(at.padding.x, at.padding.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(at.padding.x + i * 2, at.padding.y);
    await expect.poll(() => ghostShown(page), { message: 'the pull lifts' }).toBe(true);
    await page.mouse.up();
    await ghostGone(page);
    expect(placeOf(await stored(page, 'tz-short'))).toBe(placeOf(before));
    await page.waitForTimeout(700);
    // to another day, quickly
    const g = await writeInCalendar(page, 'tz-short', false);
    await expect(g).toBeFocused();
    const again = await overhangOf(page);
    await flick(page, again.padding, { x: again.padding.x - 170, y: again.padding.y }, 2);
    await ghostGone(page);
    await expect.poll(async () => (await stored(page, 'tz-short'))?.date, { message: 'the day before' }).toBe(FRIDAY);
    expect(await stored(page, 'tz-short')).toMatchObject({ title: `${before!.title}!`, start: '09:00' });
    // let go after Esc, it lives on
    await writeInCalendar(page, 'tz-short', false);
    await pullEscRelease(page, 'tz-short', (await overhangOf(page)).padding);
    await expectAlive(page, 'tz-short');
  });
});

test.describe('Ziehen beim Schreiben: Blatt ragt über den kurzen Block hinaus, Finger (R14-TZ-B2)', { tag: ['@ipad', '@kalender'] }, () => {
  test('Halten unter dem Text, unterhalb des Blocks, zieht ihn; Halten im Text dort hebt nie', async ({ page }) => {
    await calendar(page, true, true, [SHORT]);
    const before = await stored(page, 'tz-short');
    const f = await writeInCalendar(page, 'tz-short', true);
    await write(page, f);
    const at = await overhangOf(page);
    expect(await holdLifts(page, at.text), 'held on the text').toBe(false);
    await expect(f, 'the title still writes').toBeFocused();
    expect(await holdDrag(page, at.padding, { x: at.padding.x - 170, y: at.padding.y }), 'held below the text: lifted').toBe(true);
    await expectMovedAndUndone(page, 'tz-short', before!.title, before);
  });
});

test.describe('Ziehen beim Schreiben: Esc während des Zugs, Finger (R14-TZ-B1)', { tag: ['@ipad', '@board'] }, () => {
  test('Kasterl: der Finger liegt nach Esc noch – das nächste Halten hebt sofort wieder', async ({ page }) => {
    await scene(page, '/');
    const f = await openTitle(page, 'tz-card', true);
    await write(page, f);
    const from = await besideText(f);
    const lifted = await holdDrag(page, from, { x: from.x + 40, y: from.y + 48 }, {
      steps: 8,
      during: async () => {
        await page.keyboard.press('Escape');
        await ghostGone(page);
        await page.waitForTimeout(400);
      },
    });
    expect(lifted).toBe(true);
    await expect(f).toHaveCount(0);
    expect((await stored(page, 'tz-card'))?.title).toBe('Zahnarzt!');
    await page.waitForTimeout(700);
    for (let n = 1; n <= 2; n++) {
      const b = await boxOf(elementOf(page, 'tz-card'));
      const at = { x: b.x + 20, y: b.y + Math.min(b.height - 6, 22) };
      expect(await holdDrag(page, at, { x: at.x + 8, y: at.y + 3 }, { maxMs: 2500, steps: 2 }), `hold ${n} lifts`).toBe(true);
      await ghostGone(page);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }
  });
});
