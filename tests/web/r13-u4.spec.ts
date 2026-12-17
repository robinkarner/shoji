// Paket r13-u4 – Kasterl-Bedienung: Ziehen oder Text, Entf mit Rückfrage (Auftrag runde13-oberflaeche, Paket U4; U-E8, U-E9;
// N069 Frage 2, N061 V331 und V339). Geprüft im Browser, Maus 1440 × 900 und iPad hoch (Touch über CDP):
// - Ziehen bleibt die Regel: nach einem Klick (Titel bereit, Cursor am Ende) verschiebt ein Zug über den Text das Kasterl.
// - Nach einem zweiten Klick in den Text schreibt der Titel: ein Zug über den Text markiert Text (geprüft an der Auswahl im Feld),
//   das Kasterl bleibt stehen; ein Zug am Rand verschiebt es auch jetzt. Der Mauszeiger zeigt es (Textcursor über dem Text, die
//   Hand daneben). Dreifachklick markiert den ganzen Titel, Doppelklick das Wort.
// - Entf fragt (am Kasterl), ein zweites Entf löscht (Toast, Rückgängig bringt es zurück), Esc bricht ab und das
//   Feld schreibt weiter; die Rücktaste fragt ebenso; im Schreiben löschen beide Zeichen. Dasselbe am Kalender-Block (Detailkarte
//   fokussiert, U2); im Titel eines neuen Blocks markiert ein Zug Text, am Rand und rechts neben dem kurzen Titel zieht er den
//   Block ohne Seitenfehler (R13-U4-B1). Dreifach- und Doppelklick wirken auch, wenn das Board beim Öffnen der Leiste gleitet (B2).
// - iPad: Halten auf dem Text im Schreiben hebt nicht, Halten am Rand hebt; die Rücktaste nach einem Tipp aufs Kasterl fragt, nach
//   einem Tipp in den Text löscht sie ein Zeichen.
// - Die kleinste Ziehfläche eines Kasterls mit langem Titel im Schreiben (Risiko des Auftrags) wird gemessen und ausgegeben.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, mouseDrag, onScreen, type Point, test, timedMouse } from './fixtures';
import { geist, geistArt } from './kalenderFlaeche';
import { boardPanelRight } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;

interface CardInfo {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
}

/** Cards fully in view and not covered, not done, with a title of at least `min` characters, longest first. */
async function cardsInView(page: Page, min = 6): Promise<CardInfo[]> {
  const list = await page.evaluate(
    ({ least }) =>
      [...document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          const title = e.querySelector('[data-cardtitle]')?.textContent ?? '';
          return r.width > 0 && r.top > 200 && r.bottom < innerHeight - 160 && r.left > 0 && r.right < innerWidth - 20 && !!at && e.contains(at) && !/, erledigt/.test(e.getAttribute('aria-label') ?? '') && title.length >= least;
        })
        .map((e) => {
          const r = e.getBoundingClientRect();
          // the item's title: the card draws the soft hyphens of a word that does not fit a line alone (r13-si1), its field never
          // (R13-SI1-B1) – read without them
          return { id: e.getAttribute('data-itemid') ?? '', x: r.x, y: r.y, w: r.width, h: r.height, title: (e.querySelector('[data-cardtitle]')?.textContent ?? '').replace(/­/g, '') };
        }),
    { least: min },
  );
  return list.sort((a, b) => b.title.length - a.title.length);
}

const card = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`);
const field = (page: Page, id: string) => card(page, id).locator('textarea');
const question = (page: Page) => page.locator('[data-confirm="item"]');
const ghostShown = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.05));

/** The bottom padding of a card near its left edge: no text, no checkbox, no grip. */
const rim = (c: { x: number; y: number; h: number }): Point => ({ x: c.x + 10, y: c.y + c.h - 3 });

async function selection(f: Locator): Promise<[number, number]> {
  return f.evaluate((el) => [(el as HTMLTextAreaElement).selectionStart, (el as HTMLTextAreaElement).selectionEnd] as [number, number]);
}

/** A point on the first drawn line of the field, `dx` px after its start (the text starts at the field's left edge). */
async function onText(f: Locator, dx = 6): Promise<Point> {
  const b = await boxOf(f);
  return { x: b.x + dx, y: b.y + 9 };
}

/** `count` clicks at one point 120 ms apart, each stamped with its own moment (timedMouse, L-42: the page judges by the event time). */
async function clicks(page: Page, at: Point, count: number): Promise<void> {
  const m = await timedMouse(page);
  try {
    for (let i = 0; i < count; i++) await m.click(at.x, at.y, i * 120, i + 1);
  } finally {
    await m.detach();
  }
}

/** One finger over CDP: down, hold, optionally move, up. */
async function finger(page: Page, at: Point, opts: { holdMs?: number; path?: Point[] } = {}): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(opts.holdMs ?? 50);
    for (const p of opts.path ?? []) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** One finger held over CDP: down, hold `holdMs`, move by `dy` in steps, then `during` (while still down), up. */
async function heldFinger(page: Page, at: Point, holdMs: number, dy: number, during: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(holdMs);
    for (let i = 1; i <= 8; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y + (dy * i) / 8, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await during();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/**
 * Shows the hours, finds a free hour on Thursday 8 in view and creates a block there with `create` (a click, a tap); returns its
 * title field (it writes: a new block) once it has the focus.
 */
async function newBlock(page: Page, create: (at: Point) => Promise<void>, touch = false): Promise<Locator> {
  await page.getByRole('button', { name: 'Stunden anzeigen' }).first().click();
  await expect(page.getByText('10:00', { exact: true }).first()).toBeVisible();
  await page.waitForTimeout(500);
  const day = await boxOf(page.locator(CUR).locator('[aria-label="Do 8"]'));
  const x = day.x + day.width / 2;
  const bottom = (page.viewportSize()?.height ?? 900) - 60;
  let y = 0;
  for (const h of ['14:00', '15:00', '16:00', '11:00', '10:00']) {
    const b = await boxOf(page.getByText(h, { exact: true }).first());
    const yy = b.y + b.height / 2 + 6;
    const free = await page.evaluate(({ px, py }) => !document.elementFromPoint(px, py)?.closest('[data-itemid], [aria-label="Ende ändern"], [aria-label="Beginn ändern"]'), { px: x, py: yy });
    if (free && yy > 220 && yy < bottom) {
      y = yy;
      break;
    }
  }
  expect(y, 'a free hour').toBeGreaterThan(0);
  await create({ x, y });
  // r13-kd4 (KD-E7 A, KD4-E3): at the touch the first tap shows the preview – r14-al2 (E51; L-78 with N283): with the mouse too the
  // first press chooses the place; the second on „Termin“ (the kind that fits the hour grid) creates
  // r14-ak (E62): the bar with the kinds stands in a layer of its own, no longer in the day
  await expect(geist(page)).toBeVisible();
  const b = await boxOf(geistArt(page));
  if (touch) await page.waitForTimeout(450);
  await create({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
  const f = page.getByRole('textbox', { name: 'Titel bearbeiten' });
  await expect(f).toBeFocused();
  return f;
}

/** A point inside the title field right of its (short, one-line) text: beside the text, the block's (U-E8). */
async function besideText(f: Locator): Promise<Point> {
  const b = await boxOf(f);
  const at = { x: b.x + b.width - 8, y: b.y + 8 };
  const inField = await f.evaluate((el, p) => document.elementFromPoint(p.x, p.y) === el, at);
  expect(inField, 'the point lies in the field (its pointer capture is the case)').toBe(true);
  return at;
}

/** Opens the card's title by a click on its rim (selected: the caret at the end) and waits for the details to stand. */
async function selectCard(page: Page, c: CardInfo): Promise<Locator> {
  await page.mouse.click(rim(c).x, rim(c).y);
  const f = field(page, c.id);
  await expect(f).toBeFocused();
  await page.waitForTimeout(450); // the board glides beside the opening panel
  return f;
}

test.describe('r13-u4 Ziehen oder Text, Entf fragt – Board, Maus 1440', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('selected (after one click): a pull over the title text drags the card; Entf asks, the Rücktaste deletes a letter (N421)', async ({ page }) => {
    const c = (await cardsInView(page, 10))[0];
    const f = await selectCard(page, c);
    expect(await selection(f)).toEqual([c.title.length, c.title.length]);
    const from = await onText(f, 8);
    const before = await boxOf(card(page, c.id));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 6, from.y);
    await expect.poll(() => ghostShown(page), { message: 'the pull over the text lifts the card' }).toBe(true);
    for (let i = 1; i <= 16; i++) {
      await page.mouse.move(from.x + 6 + (before.width + 35) * (i / 16), from.y + 2);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(900);
    expect((await boxOf(card(page, c.id))).x - before.x, 'moved one column on').toBeGreaterThan(before.width / 2);
    // selected again: Entf asks (V331), the title keeps every letter
    const now = (await cardsInView(page, 1)).find((k) => k.id === c.id)!;
    const f2 = await selectCard(page, now);
    await page.keyboard.press('Delete');
    await expect(question(page)).toBeVisible();
    await expect(question(page)).toContainText(`„${c.title}“ löschen?`);
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    await expect(f2, 'Esc: the title is ready again').toBeFocused();
    expect(await f2.inputValue()).toBe(c.title);
    // N421 (Robin: the delete key in the open title deletes a character): the Rücktaste deletes the last letter, no question
    await page.keyboard.press('Backspace');
    await expect(question(page)).toHaveCount(0);
    expect(await f2.inputValue()).toBe(c.title.slice(0, -1));
  });

  test('writing (a second click on the text): a pull marks text and the card stays; at the rim it drags; the pointer shows it', async ({ page }) => {
    const c = (await cardsInView(page, 12))[0];
    const f = await selectCard(page, c);
    expect(await f.evaluate((el) => (el as HTMLElement).style.cursor), 'selected: the hand over the title').toBe('pointer');
    // a click without movement on the text: the caret jumps there, the title writes
    const at = await onText(f, 4);
    await page.mouse.click(at.x, at.y);
    const [s0, e0] = await selection(f);
    expect(s0).toBe(e0);
    expect(s0, 'the caret stands at the click').toBeLessThan(c.title.length);
    // the pointer: the text cursor over the text, the hand beside it (the rim below the last line)
    await page.mouse.move(at.x + 10, at.y);
    await expect.poll(() => f.evaluate((el) => (el as HTMLElement).style.cursor)).toBe('text');
    const fb = await boxOf(f);
    await page.mouse.move(fb.x + fb.width - 2, fb.y + fb.height - 2);
    // a pull over the text marks text, nothing lifts
    const before = await boxOf(card(page, c.id));
    await mouseDrag(page, await onText(f, 3), await onText(f, 70), { steps: 12 });
    expect(await ghostShown(page)).toBe(false);
    const [s, e] = await selection(f);
    expect(e - s, 'text is marked').toBeGreaterThan(3);
    await expect(f).toBeFocused();
    const still = await boxOf(card(page, c.id));
    expect(Math.abs(still.x - before.x) + Math.abs(still.y - before.y), 'the card stays').toBeLessThan(1);
    // Entf while writing deletes the marked letters, not the card
    await page.keyboard.press('Delete');
    await expect(question(page)).toHaveCount(0);
    expect((await f.inputValue()).length).toBe(c.title.length - (e - s));
    // the rim still drags the card while writing – measured anew: since r13-k1 the card follows the typed lines, the deletion
    // may have taken one away (the old rim then lay on the card below)
    const now = await boxOf(card(page, c.id));
    const r = rim({ x: now.x, y: now.y, h: now.height });
    await page.mouse.move(r.x, r.y);
    await page.mouse.down();
    await page.mouse.move(r.x + 6, r.y);
    await expect.poll(() => ghostShown(page), { message: 'a pull at the rim lifts the writing card' }).toBe(true);
    for (let i = 1; i <= 16; i++) {
      await page.mouse.move(r.x + 6 + (before.width + 35) * (i / 16), r.y);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(900);
    expect((await boxOf(card(page, c.id))).x - before.x, 'moved one column on').toBeGreaterThan(before.width / 2);
  });

  test('a triple click marks the whole title, a double click the word; Rücktaste after an arrow deletes one letter', async ({ page }) => {
    const c = (await cardsInView(page, 12)).find((k) => /^[A-Za-zÄÖÜäöüß]{4,} /.test(k.title)) ?? (await cardsInView(page, 12))[0];
    const f = await selectCard(page, c);
    const at = await onText(f, 6);
    await page.mouse.click(at.x, at.y, { clickCount: 3 });
    expect(await selection(f)).toEqual([0, c.title.length]);
    // Escape: back to the card; a click and a double click on the first word
    await page.keyboard.press('Escape');
    await expect(f).toHaveCount(0);
    const now = (await cardsInView(page, 1)).find((k) => k.id === c.id)!;
    const f2 = await selectCard(page, now);
    const w = await onText(f2, 6);
    await page.mouse.dblclick(w.x, w.y);
    const [s, e] = await selection(f2);
    expect(s).toBe(0);
    // the word without the space after it (as the double click on a closed card, core wordRangeAt)
    expect(e).toBe(c.title.search(/[^A-Za-zÄÖÜäöüß0-9_]/));
    // an arrow writes: Rücktaste deletes a letter
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Backspace');
    await expect(question(page)).toHaveCount(0);
    expect(await f2.inputValue()).toBe(c.title.slice(0, -1));
  });

  // R13-U4-B2: the panel opens with the first click and the board glides – the second and third click land beside the card, on a
  // neighbour or on free space; the second-tap guard gives both to the card clicked first
  test('a triple click on a closed card while the board glides with the opening panel marks the whole title, a double click the word', async ({ page }) => {
    const list = (await cardsInView(page, 12)).filter((k) => k.x > 700 && /^[A-Za-zÄÖÜäöüß]{4,} /.test(k.title));
    expect(list.length, 'two cards in the right half').toBeGreaterThan(1);
    // the triple click: every click after the first lands where the board glided to – the card's body, a neighbour, free space
    const c = list[0];
    const t = await boxOf(card(page, c.id).locator('[data-cardtitle]'));
    await clicks(page, { x: t.x + 8, y: t.y + 8 }, 3);
    const f = field(page, c.id);
    await expect(f).toBeFocused();
    await expect.poll(() => selection(f), { message: 'the whole title is marked' }).toEqual([0, c.title.length]);
    // it writes: Entf deletes the marked title, no question; Esc keeps the title as it was
    await page.keyboard.press('Delete');
    await expect(question(page)).toHaveCount(0);
    expect(await f.inputValue()).toBe('');
    await page.keyboard.press('Escape');
    await expect(f).toHaveCount(0);
    await expect(card(page, c.id).locator('[data-cardtitle]')).toHaveText(c.title);
    // the double click with the panel closed again (a fresh page): the first word
    await gotoReady(page, '/');
    const d = list[1];
    const dt = await boxOf(card(page, d.id).locator('[data-cardtitle]'));
    await clicks(page, { x: dt.x + 8, y: dt.y + 8 }, 2);
    const df = field(page, d.id);
    await expect(df).toBeFocused();
    await expect.poll(() => selection(df), { message: 'the first word is marked' }).toEqual([0, d.title.search(/[^A-Za-zÄÖÜäöüß0-9_]/)]);
  });

  test('Entf asks at the card, a second Entf deletes (toast, Rückgängig brings it back); a held Entf asks once', async ({ page }) => {
    const c = (await cardsInView(page, 4))[0];
    const f = await selectCard(page, c);
    // held: one question, the repeats swallowed (none confirms)
    await page.keyboard.down('Delete');
    for (let i = 0; i < 5; i++) {
      await page.waitForTimeout(35);
      await page.keyboard.down('Delete');
    }
    await page.keyboard.up('Delete');
    await expect(question(page)).toBeVisible();
    await expect(card(page, c.id)).toHaveCount(1);
    expect(await f.inputValue()).toBe(c.title);
    // the question stands at the card: right-aligned below (or above) it
    const q = await boxOf(page.getByRole('alertdialog'));
    const cb = await boxOf(card(page, c.id));
    expect(Math.abs(q.x + q.width - (cb.x + cb.width)), 'right-aligned with the card').toBeLessThan(2);
    expect(q.y >= cb.y + cb.height - 1 || q.y + q.height <= cb.y + 1, 'below or above the card').toBe(true);
    await expect(page.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await page.keyboard.press('Delete');
    await expect(question(page)).toHaveCount(0);
    await expect(card(page, c.id)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await page.keyboard.press('Control+z');
    await expect(card(page, c.id)).toHaveCount(1);
  });

  test('Enter ends the writing with the card focused: Entf then asks, „Abbrechen“ keeps it; Esc in the question keeps it as well', async ({ page }) => {
    const c = (await cardsInView(page, 4))[0];
    const f = await selectCard(page, c);
    await page.keyboard.type('!');
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid)).toBe(c.id);
    await page.keyboard.press('Delete');
    await expect(question(page)).toContainText(`„${c.title}!“ löschen?`);
    await page.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(card(page, c.id)).toHaveCount(1);
    await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid)).toBe(c.id);
    await page.keyboard.press('Backspace');
    await expect(question(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    await expect(card(page, c.id)).toHaveCount(1);
  });

  test('the least drag surface of a writing card with a long title (measured: free border, right of short lines, meta line)', async ({ page }) => {
    const c = (await cardsInView(page, 20))[0];
    const f = await selectCard(page, c);
    await page.keyboard.press('End'); // writing
    // the free rim around the drawn lines (the card's: it drags): the field's offset in the card, the lines it holds, the card's
    // padding below them and the meta line, the room right of the field up to the checkbox column (the checkbox toggles)
    const free = await page.evaluate(
      ({ id }) => {
        const host = document.querySelector<HTMLElement>(`[data-tabscene="active"] [data-itemid="${id}"]`)!;
        const ta = host.querySelector('textarea')!;
        const box = host.getBoundingClientRect();
        const t = ta.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(ta).lineHeight);
        const lines = Math.round(ta.scrollHeight / lh);
        const check = host.parentElement?.parentElement?.querySelector('[data-checkfor]')?.getBoundingClientRect();
        return {
          cardW: Math.round(box.width),
          cardH: Math.round(box.height),
          lines,
          left: Math.round(t.left - box.left),
          top: Math.round(t.top - box.top),
          bottom: Math.round(box.bottom - (t.top + lines * lh)),
          rightToCheckbox: check ? Math.round(check.left - t.right) : null,
        };
      },
      { id: c.id },
    );
    // the rim stays a target on every side: the left padding (14 px with the border) and at least the compact padding (6 px)
    expect(free.lines).toBeGreaterThan(1);
    expect(free.left).toBeGreaterThanOrEqual(13);
    expect(free.top).toBeGreaterThanOrEqual(5);
    expect(free.bottom).toBeGreaterThanOrEqual(5);
    console.log(`r13-u4 least drag surface: ${JSON.stringify(free)}`);
    await expect(f).toBeFocused();
  });

  // R13-K1-N1 (Ist-Aufnahme for r13-ts1, TS1-E4): what the board does after a pull beside the text of a writing title – the measure
  // for the pinboard's item card (r13-u3 (d) checks the same)
  test('R13-K1-N1: while the title writes (a character typed), a pull beside the text – the card’s left padding – drags the card one column on; the title is saved and closed afterwards', async ({ page }) => {
    const c = (await cardsInView(page, 6))[0];
    const f = await selectCard(page, c);
    await page.keyboard.press('End');
    await page.keyboard.type('Q');
    await expect(f).toHaveValue(`${c.title}Q`);
    const before = await boxOf(card(page, c.id));
    const from = { x: before.x + 5, y: before.y + before.height / 2 };
    expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.tagName, from), 'the press lies beside the text, not on the field').not.toBe('TEXTAREA');
    await mouseDrag(page, from, { x: from.x + before.width + 35, y: from.y }, { steps: 16 });
    await expect.poll(async () => (await boxOf(card(page, c.id))).x - before.x, { message: 'the card moved one column on' }).toBeGreaterThan(before.width / 2);
    await expect.poll(async () => (await boxOf(card(page, c.id))).x, { message: 'the card has landed' }).toBe((await boxOf(card(page, c.id))).x);
    // the title after the pull: saved, and no longer open
    await expect(field(page, c.id), 'the title is closed').toHaveCount(0);
    const escaped = c.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    await expect(card(page, c.id), 'the typed character is saved').toHaveAttribute('aria-label', new RegExp(`^${escaped}Q,`));
  });
});

test.describe('r13-u4 Ziehen oder Text, Entf fragt – Kalender, Maus 1440', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test('a block: Entf with the detail card focused asks, a second Entf deletes; the Rücktaste asks as well, Esc keeps it', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const blk = await onScreen(page.locator(CUR).locator('[data-itemid]'), { inset: { top: 200, bottom: 20, right: 380 } });
    const id = (await blk.getAttribute('data-itemid'))!;
    const block = page.locator(CUR).locator(`[data-itemid="${id}"]`);
    await block.click();
    // r13-kd3 (V429): the click opened the title in the block – Esc ends it, the focused card then takes the keys
    await page.keyboard.press('Escape');
    await page.locator(`${SCENE} [data-detailcard]`).focus();
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toBeFocused();
    await page.keyboard.press('Backspace');
    await expect(question(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    await expect(block).toHaveCount(1);
    await page.keyboard.press('Delete');
    await expect(question(page)).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(block).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await page.keyboard.press('Control+z');
    await expect(block).toHaveCount(1);
  });

  test('the title of a new block writes: a pull over its text marks text; at its rim the block moves', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const f = await newBlock(page, (p) => page.mouse.click(p.x, p.y));
    await page.keyboard.type('Zahnarzt Termin vereinbaren');
    // a pull over the text marks text
    const fb = await boxOf(f);
    await mouseDrag(page, { x: fb.x + 3, y: fb.y + 8 }, { x: fb.x + 60, y: fb.y + 8 }, { steps: 10 });
    expect(await ghostShown(page)).toBe(false);
    const [s, e] = await selection(f);
    expect(e - s, 'text is marked').toBeGreaterThan(3);
    // the rim beside the field: the block moves (its title saved). r13-kd4: a new block is selected (the state after a click, KD-E6
    // A) and keeps its grips while its title is open (KD3) – its bottom rim is the end grip now, the left rim beside the field drags
    const blk = page.locator(CUR).locator('[aria-label^="Zahnarzt Termin vereinbaren"]');
    const bb = await boxOf(f.locator('xpath=ancestor::*[@data-itemid][1]'));
    const from = { x: bb.x + 4, y: fb.y + fb.height / 2 };
    expect(fb.x, 'the left rim lies beside the field').toBeGreaterThan(from.x);
    await mouseDrag(page, from, { x: from.x, y: from.y + 70 }, { steps: 14 });
    await page.waitForTimeout(900);
    await expect(f).toHaveCount(0);
    await expect(blk).toHaveCount(1);
    expect((await boxOf(blk)).y - bb.y, 'the block moved down').toBeGreaterThan(30);
  });

  // R13-U4-B1: right of a short title inside its field – the largest drag surface of a one-line block; the field is RNGH's pointer
  // capture target there and must not leave the page in the middle of the pull (before: „setPointerCapture … InvalidStateError“)
  test('a new block: a pull right of its short title (inside the field) moves it a day on, without a page error; the title is kept', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await gotoReady(page, '/calendar');
    const f = await newBlock(page, (p) => page.mouse.click(p.x, p.y));
    await page.keyboard.type('Zahnarzt');
    const from = await besideText(f);
    await page.mouse.move(from.x, from.y);
    await expect.poll(() => f.evaluate((el) => (el as HTMLElement).style.cursor), 'beside the text: the hand').toBe('pointer');
    const host = f.locator('xpath=ancestor::*[@data-itemid][1]');
    const bb = await boxOf(host);
    const col = (await boxOf(page.locator(CUR).locator('[aria-label="Do 8"]'))).width;
    await page.mouse.down();
    await page.mouse.move(from.x + 6, from.y);
    await expect.poll(() => ghostShown(page), { message: 'the pull beside the text lifts the block' }).toBe(true);
    await expect(page.locator('[data-dragghost]').filter({ hasText: 'Zahnarzt' }).first(), 'the ghost shows the typed title').toBeVisible();
    for (let i = 1; i <= 14; i++) {
      await page.mouse.move(from.x + 6 + (col * i) / 14, from.y + (70 * i) / 14);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(900);
    expect(errors, 'no page error').toEqual([]);
    await expect(f).toHaveCount(0);
    const blk = page.locator(CUR).locator('[aria-label^="Zahnarzt"]');
    await expect(blk).toHaveCount(1);
    const nb = await boxOf(blk);
    expect(nb.x - bb.x, 'a day on').toBeGreaterThan(col / 2);
    expect(nb.y - bb.y, 'and down').toBeGreaterThan(30);
  });
});

test.describe('r13-u4 Ziehen oder Text, Rücktaste – iPad hoch (Touch)', { tag: ['@ipad', '@board', '@details'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('holding on the text while writing lifts nothing (the text’s), holding at the rim lifts; Rücktaste after a tap on the text deletes a letter, after a tap on the card too (N421)', async ({ page }) => {
    await gotoReady(page, '/');
    // a card the overlay does not cover, its title edited in the card – r13-g5 (N083/V408): the overlay stands on the right,
    // so the card lies left of its 320 px (before: the right half, the overlay on the left)
    const c = (await cardsInView(page, 10)).find((k) => k.x + k.w <= 820 - 320 - 4)!;
    expect(c, 'a card left of the overlay').toBeTruthy();
    await finger(page, rim(c));
    // r14-et (N310, L-78): the first tap opens the title „selected“ (a second tap from r14-al1 until then, E40 (2))
    const f = field(page, c.id);
    await expect(f).toBeFocused();
    await page.waitForTimeout(500);
    // a tap on the text: writing (the caret jumps there) – the Rücktaste deletes the letter before it, no question (R13-U4-B4: no
    // key in between, the tap alone writes)
    const fb0 = await boxOf(f);
    await finger(page, { x: fb0.x + 30, y: fb0.y + 9 });
    await page.waitForTimeout(300);
    const [caret, caretEnd] = await selection(f);
    expect(caret, 'the caret stands at the tap, inside the first line').toBe(caretEnd);
    expect(caret).toBeGreaterThan(0);
    expect(caret).toBeLessThan(c.title.length);
    await page.keyboard.press('Backspace');
    await expect(question(page)).toHaveCount(0);
    expect(await f.inputValue()).toBe(c.title.slice(0, caret - 1) + c.title.slice(caret));
    // N421 (Robin: the keyboard's delete key in the open title deletes a character): Esc gives the title back; a tap on the card
    // opens it ready again (the caret at the end) – the Rücktaste deletes the last letter, no question
    await page.keyboard.press('Escape');
    await expect(f).toHaveCount(0);
    const again = await boxOf(card(page, c.id));
    await finger(page, rim({ x: again.x, y: again.y, h: again.height }));
    await expect(f).toBeFocused();
    await page.waitForTimeout(500);
    expect(await selection(f)).toEqual([c.title.length, c.title.length]);
    await page.keyboard.press('Backspace');
    await expect(question(page)).toHaveCount(0);
    expect(await f.inputValue()).toBe(c.title.slice(0, -1));
    const fb = await boxOf(f);
    // holding on the text: no lift – the hold of 450 ms and a move belong to the text (the system's loupe and selection)
    const t = { x: fb.x + 8, y: fb.y + 9 };
    let liftedOnText = true;
    await heldFinger(page, t, 450, 30, async () => {
      liftedOnText = await ghostShown(page);
    });
    expect(liftedOnText, 'held on the text: nothing lifts').toBe(false);
    // (the emulated finger has no loupe: its move scrolls the board – the card is not lifted, its field stays open)
    await page.waitForTimeout(300);
    await expect(f, 'the title still writes').toBeFocused();
    const atRim = await boxOf(card(page, c.id));
    // holding at the rim lifts it (the ghost stands while the finger is down)
    const from = rim({ x: atRim.x, y: atRim.y, h: atRim.height });
    let liftedAtRim = false;
    await heldFinger(page, from, 450, 60, async () => {
      liftedAtRim = await ghostShown(page);
    });
    expect(liftedAtRim, 'held at the rim: lifted').toBe(true);
  });
});

test.describe('r13-u4 Ziehen oder Text – Kalender, iPad hoch (Touch)', { tag: ['@ipad', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  // R13-U4-B1 at the touch: in the mobile web the calendar drags at the grip (Plan §6.7 Nr. 2, the body knows only the tap) –
  // holding inside a new block's title field lifts nothing and raises no page error; the field keeps writing. r13-kd3 (KD-E4 B, as
  // on the board): a selected block keeps its grip while its title is open (before: no grip while editing) – the hold stands in
  // the field's middle (before: right of the short title, the field is narrower beside a grip). Natively the hold lifts (touch mode) – there the lift comes from the hold's
  // timer, not from a pointer event, and the field stays until the drop (Handtest H-32).
  test('a new block in the mobile web: holding inside its title field lifts nothing, no page error; the title keeps writing', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await gotoReady(page, '/calendar');
    const f = await newBlock(page, (p) => finger(page, p), true);
    await page.keyboard.type('Zahnarzt');
    const fb = await boxOf(f);
    const from = { x: fb.x + fb.width / 2, y: fb.y + 8 };
    expect(await f.evaluate((el, p) => document.elementFromPoint(p.x, p.y) === el, from), 'the point lies in the field').toBe(true);
    let lifted = true;
    await heldFinger(page, from, 450, 0, async () => {
      lifted = await ghostShown(page);
    });
    expect(lifted, 'held beside the text: nothing lifts (grip mode)').toBe(false);
    await page.waitForTimeout(300);
    expect(errors, 'no page error').toEqual([]);
    await expect(f, 'the title still writes').toBeFocused();
    expect(await f.inputValue()).toBe('Zahnarzt');
  });
});
