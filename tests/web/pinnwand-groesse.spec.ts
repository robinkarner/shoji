// Pinboard: a card's size (Paket r14-gl6, Auftrag runde14-1.1-grundlagen Fassung 3; N378
// G-E16, E27). The scenarios S10 to S15 of SYNTHESE §5 block B (.werkstatt/n378-pinnwand/):
// S10 the bottom pill is there while a note is written (also a new one), S11 a pull of the right pill without a net change leaves
// the card as it was (its text not cut), S12 a press with a jiggle on a pill changes nothing, the reset double tap takes a jiggle,
// a tap on the bottom band of the chosen note writes (touch), S13 a pull cancelled by the system stores nothing (touch only), S14 a
// note with a fixed height whose text does not fit shows the fade and „Ganz zeigen“ (a deviation from KONZEPT-LEINWAND §3 until
// Robin's choice R4), S15 (PW-10, built in the Sammelrunde r14-gl5) the height stays while the width is pulled and changes
// at most once after the release. Nachbesserung: S10 also
// pulls the bottom pill while writing and types on (R14-GL6-B4), S14b a note at 96 px: a small fade, no bar while written (G6, G3).
// Mouse 1440 (desktop), touch 820 × 1180 (ipad) and 1180 × 820 (a block in the project ipad), the touch over CDP.
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, openCanvasAt, type Point, test, timedMouse } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const writer = (page: Page): Locator => page.locator(`${SCENE} [data-cardediting]`);
const field = (page: Page): Locator => writer(page).getByRole('textbox', { name: 'Dokument' });
const pill = (page: Page, id: string, which: 'width' | 'height'): Locator => page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grippill="${which}"]`);
const wholeButton = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-cardwhole]`);
const centre = (b: { x: number; y: number; width: number; height: number }): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

type Hook = {
  ui(): { editing?: { id: string; kind: string } } | null;
  rects(): { id: string; height: number; width: number }[];
  camera(): { zoom: number };
};
const editing = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.ui()?.editing);
const drawn = (page: Page, id: string) => page.evaluate((cid) => (window as unknown as { __appCanvas: Hook }).__appCanvas.rects().find((r) => r.id === cid)?.height ?? 0, id);

interface StoredCard {
  width: number;
  height?: number;
  updatedAt: number;
}
function stored(page: Page, id: string): Promise<StoredCard | undefined> {
  return page.evaluate(
    (cid) =>
      new Promise<StoredCard | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('canvas_cards', 'readonly').objectStore('canvas_cards').get(cid);
          get.onsuccess = () => {
            resolve(get.result as StoredCard | undefined);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

/** One finger's tap over CDP (Playwright's own tap did not choose a card on the pinboard). */
async function fingerTap(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/**
 * A press that moves along `path` (offsets from `from`) before it lets go – a jiggle or a pull there and back; `cancel` ends it
 * with touchCancel (the system took the touch). Mouse: down, moves, up.
 */
async function pressAlong(page: Page, from: Point, path: Point[], touch: boolean, cancel = false): Promise<void> {
  if (!touch) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const d of path) {
      await page.mouse.move(from.x + d.x, from.y + d.y);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    for (const d of path) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + d.x, y: from.y + d.y, id: 1 }] });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: cancel ? 'touchCancel' : 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The pinboard at 100 % at the world's origin (notes in a row at y 48, documents at y 192). */
const openAt100 = (page: Page) => openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);

/** Chooses a card with a press on its upper part, in the middle across. */
async function choose(page: Page, id: string, touch: boolean): Promise<void> {
  const b = await boxOf(card(page, id));
  const at = { x: b.x + b.width / 2, y: b.y + Math.min(14, b.height / 2) };
  if (touch) await fingerTap(page, at);
  else await page.mouse.click(at.x, at.y);
  await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
}

/** The chosen card written in: a second press on its upper part after the double-tap window. */
async function writeChosen(page: Page, id: string, touch: boolean): Promise<void> {
  await page.waitForTimeout(600);
  const b = await boxOf(card(page, id));
  const at = { x: b.x + b.width / 2, y: b.y + Math.min(14, b.height / 2) };
  if (touch) await fingerTap(page, at);
  else await page.mouse.click(at.x, at.y);
  await expect(field(page)).toBeFocused();
  await expect.poll(async () => (await editing(page))?.id).toBe(id);
}

async function stopWriting(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await editing(page))?.id).toBeUndefined();
}

/** The note's text replaced by `lines` list lines (written in its card, Ctrl+A, the text, Esc). */
async function noteLines(page: Page, n: number, touch: boolean): Promise<string> {
  const text = Array.from({ length: n }, (_, i) => `- Zeile ${i + 1}`).join('\n');
  await choose(page, NOTE, touch);
  await writeChosen(page, NOTE, touch);
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(text);
  await stopWriting(page);
  // a second Esc lets go of the card: the next choose() chooses it, it does not write in it again
  await page.keyboard.press('Escape');
  await expect(card(page, NOTE)).not.toHaveAttribute('data-chosen', '1');
  await page.waitForTimeout(900);
  return text;
}

/** The text of the field written in (its content element answers like a textarea, CodeMirrorField). */
const fieldText = (page: Page): Promise<string> => field(page).evaluate((el) => (el as unknown as { value: string }).value);

/** No toast „Kartengröße geändert“ (the undo entry of a size change). */
const noSizeToast = (page: Page) => expect(page.getByText('Kartengröße geändert')).toHaveCount(0);

// ---------------------------------------------------------------------------------------------------------------- the cases

async function s10PillWhileWriting(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  await choose(page, NOTE, touch);
  await expect(pill(page, NOTE, 'height')).toHaveCount(1);
  await expect(pill(page, NOTE, 'width')).toHaveCount(1);
  await writeChosen(page, NOTE, touch);
  await page.waitForTimeout(300);
  await expect(pill(page, NOTE, 'height'), 'the bottom pill while the note is written (E27)').toHaveCount(1);
  await expect(pill(page, NOTE, 'width')).toHaveCount(1);
  // R14-GL6-B4 (Nachbesserung): the bottom pill pulled while the note is written – the writing goes on, the next keys land in the
  // text (with the mouse the press took the focus to the surface before)
  const before = await fieldText(page);
  await page.keyboard.press('Control+End');
  await page.waitForTimeout(500);
  await pressAlong(page, centre(await boxOf(pill(page, NOTE, 'height'))), [1, 2, 3, 4].map((i) => ({ x: 0, y: 6 * i })), touch);
  await expect.poll(async () => (await stored(page, NOTE))?.height, { message: 'the pull set the height' }).toBeGreaterThan(0);
  await expect(field(page), 'the text keeps the focus after the pull').toBeFocused();
  expect((await editing(page))?.id, 'still written').toBe(NOTE);
  await page.keyboard.insertText(' X');
  await expect.poll(() => fieldText(page)).toBe(`${before} X`);
  await stopWriting(page);
  await page.keyboard.press('Escape');
  // a new note (a double press on free space) starts written – with both pills
  const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
  const free = { x: s.x + 14, y: s.y + 170 };
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    try {
      for (const pause of [100, 0]) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: free.x, y: free.y, id: 1 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        if (pause) await page.waitForTimeout(pause);
      }
    } finally {
      await cdp.detach();
    }
  } else {
    const mouse = await timedMouse(page);
    await mouse.click(free.x, free.y, 0);
    await mouse.click(free.x, free.y, 120, 2);
    await mouse.detach();
  }
  await expect(field(page)).toBeFocused();
  const id = (await editing(page))?.id;
  expect(id, 'a new note is written').toBeTruthy();
  await expect(pill(page, id!, 'height'), 'the new note’s bottom pill').toHaveCount(1);
  await expect(pill(page, id!, 'width')).toHaveCount(1);
}

async function s11NoNetChange(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  await noteLines(page, 12, touch);
  await choose(page, NOTE, touch);
  const h0 = await drawn(page, NOTE);
  const w0 = (await stored(page, NOTE))!.width;
  expect(h0, 'twelve lines make the note high').toBeGreaterThan(200);
  // past the least way (mouse 5 px, touch 8 px) and back to the start
  const d = touch ? 12 : 8;
  await pressAlong(page, centre(await boxOf(pill(page, NOTE, 'width'))), [{ x: d / 2, y: 0 }, { x: d, y: 0 }, { x: d / 2, y: 0 }, { x: 0, y: 0 }], touch);
  await page.waitForTimeout(1000);
  expect(await drawn(page, NOTE), 'the drawn height as before').toBeCloseTo(h0, 0);
  const frame = await boxOf(card(page, NOTE));
  expect(Math.abs(frame.height - h0), 'the card’s frame as high as its drawn height (its text not cut)').toBeLessThanOrEqual(1);
  const s = (await stored(page, NOTE))!;
  expect([s.width, s.height]).toEqual([w0, undefined]);
  await noSizeToast(page);
}

async function s12Jiggle(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  await choose(page, NOTE, touch);
  const w0 = (await stored(page, NOTE))!.width;
  // a press with a jiggle on each pill changes nothing – with the mouse the Gebrauchsprobe's (2,1), (3,−1), (1,2) and a (4,4) that
  // crosses the least way on the diagonal before it comes back (GP4, GP-21: Windows counts up to 4 px as a click)
  const jiggle = touch ? [{ x: 0, y: 2 }, { x: 2, y: 2 }] : [{ x: 2, y: 1 }, { x: 3, y: -1 }, { x: 4, y: 4 }, { x: 1, y: 2 }];
  for (const which of ['height', 'width'] as const) {
    await pressAlong(page, centre(await boxOf(pill(page, NOTE, which))), jiggle, touch);
    await page.waitForTimeout(500);
    const s = (await stored(page, NOTE))!;
    expect([s.width, s.height], `${which}: no size stored`).toEqual([w0, undefined]);
  }
  await noSizeToast(page);
  // a fixed height, then the reset double tap with a jiggle takes it back
  const p = centre(await boxOf(pill(page, NOTE, 'height')));
  await pressAlong(page, p, [{ x: 0, y: 10 }, { x: 0, y: 20 }, { x: 0, y: 40 }], touch);
  await expect.poll(async () => (await stored(page, NOTE))?.height, { message: 'the pull sets a fixed height' }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const q = centre(await boxOf(pill(page, NOTE, 'height')));
  await pressAlong(page, q, [{ x: 0, y: 2 }], touch);
  await page.waitForTimeout(100);
  await pressAlong(page, q, [], touch);
  await expect.poll(async () => (await stored(page, NOTE))?.height, { message: 'the double tap with a jiggle takes the fixed height back' }).toBeUndefined();
  if (!touch) return;
  // the touch: a tap on the bottom band (10 px inside the chosen note) writes in it
  await page.waitForTimeout(600);
  const c = await boxOf(card(page, NOTE));
  await fingerTap(page, { x: c.x + c.width / 3, y: c.y + c.height - 10 });
  await expect(field(page)).toBeFocused();
  await expect.poll(async () => (await editing(page))?.id).toBe(NOTE);
}

async function s13Cancel(page: Page): Promise<void> {
  await openAt100(page);
  await choose(page, NOTE, true);
  const w0 = (await stored(page, NOTE))!.width;
  await pressAlong(page, centre(await boxOf(pill(page, NOTE, 'width'))), [16, 32, 48, 64, 80].map((x) => ({ x, y: 0 })), true, true);
  await page.waitForTimeout(500);
  const s = (await stored(page, NOTE))!;
  expect([s.width, s.height], 'a cancelled pull stores nothing').toEqual([w0, undefined]);
  await noSizeToast(page);
}

async function s14FixedHeightCut(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  await noteLines(page, 12, touch);
  await choose(page, NOTE, touch);
  const h0 = await drawn(page, NOTE);
  // the bottom pill pulled up to 80 world px
  await pressAlong(page, centre(await boxOf(pill(page, NOTE, 'height'))), [1, 2, 3, 4, 5, 6].map((i) => ({ x: 0, y: -((h0 - 80) * i) / 6 })), touch);
  await expect.poll(async () => (await stored(page, NOTE))?.height).toBe(80);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  // the cut text shows the fade and „Ganz zeigen“ (like a document), nothing cut without a sign
  await expect(wholeButton(page, NOTE), '„Ganz zeigen“ at the note').toHaveCount(1);
  await choose(page, NOTE, touch);
  const button = wholeButton(page, NOTE);
  if (touch) await button.tap();
  else await button.click();
  await expect.poll(() => drawn(page, NOTE), { message: 'shown whole' }).toBeGreaterThan(80);
}

/**
 * S14b (R14-GL6-G6, G3; Nachbesserung): a note pulled to 96 px whose text does not fit – the fade over its foot is a share of the
 * card (12 px here; before 56, it ate the only line), its first line whole above it. Written in, the text scrolls inside the card
 * without a bar of its own (scrollbar-width none, a wanted scroll area) and its last line shown fades while more lies below.
 */
async function s14bSmallFixedNote(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  await noteLines(page, 12, touch);
  await choose(page, NOTE, touch);
  const h0 = await drawn(page, NOTE);
  await pressAlong(page, centre(await boxOf(pill(page, NOTE, 'height'))), [1, 2, 3, 4, 5, 6].map((i) => ({ x: 0, y: -((h0 - 96) * i) / 6 })), touch);
  await expect.poll(async () => (await stored(page, NOTE))?.height).toBe(96);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const ramp = await boxOf(card(page, NOTE).locator('[data-cardfade]'));
  expect(ramp.height, 'the fade a share of the card: 12 px at 96').toBeLessThanOrEqual(12.5);
  const firstBottom = await card(page, NOTE)
    .locator('[data-reader]')
    .evaluate((el) => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      if (!text) return Number.NaN;
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getClientRects()[0]?.bottom ?? Number.NaN;
    });
  expect(firstBottom, 'the first line whole above the fade').toBeLessThanOrEqual(ramp.y + 0.5);
  // r14-gl5 Sammelrunde (R14-GL6-G6): „Ganz zeigen“ in the line grid – its text's middle on the middle of a line it replaces (not
  // the first), every line above that one whole above the fade (before: on the bottom edge, 6 px under the slot with a mouse)
  const lines = await card(page, NOTE)
    .locator('[data-reader]')
    .evaluate((el) => {
      const out: { top: number; bottom: number }[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!n.textContent?.trim()) continue;
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) if (r.height > 0 && !out.some((o) => Math.abs(o.top + o.bottom - r.top - r.bottom) <= 6)) out.push({ top: r.top, bottom: r.bottom });
      }
      return out.sort((a, b) => a.top - b.top);
    });
  const label = await boxOf(wholeButton(page, NOTE).getByText('Ganz zeigen'));
  const mid = label.y + label.height / 2;
  const slot = lines.findIndex((l) => Math.abs((l.top + l.bottom) / 2 - mid) <= 1);
  const seen = `lines ${lines.map((l) => `${Math.round(l.top)}–${Math.round(l.bottom)}`).join(' ')}, „Ganz zeigen“ ${Math.round(label.y)}–${Math.round(label.y + label.height)}`;
  expect(slot, `„Ganz zeigen“ on the middle of a line, not the first (${seen})`).toBeGreaterThanOrEqual(1);
  expect(lines[slot - 1]!.bottom, 'the line above it whole, over the foot').toBeLessThanOrEqual(ramp.y + ramp.height + 0.5);
  await choose(page, NOTE, touch);
  await writeChosen(page, NOTE, touch);
  const scroller = writer(page).locator('.cm-scroller');
  const look = await scroller.evaluate((el) => ({ bar: getComputedStyle(el).getPropertyValue('scrollbar-width'), area: el.hasAttribute('data-scrollarea'), over: el.scrollHeight - el.clientHeight }));
  expect(look.bar, 'no bar of its own').toBe('none');
  expect(look.area, 'a wanted scroll area').toBe(true);
  expect(look.over, 'the text scrolls inside the card').toBeGreaterThan(0);
  await scroller.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(writer(page).locator('.cm-editor'), 'more below: the last line shown fades').toHaveClass(/cm-more-below/);
  await page.keyboard.press('Control+End');
  await expect(writer(page).locator('.cm-editor'), 'at the end: no fade').not.toHaveClass(/cm-more-below/);
}

async function s15HeightWhileWidth(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  await noteLines(page, 12, touch);
  await choose(page, NOTE, touch);
  // the card's frame on the screen (100 %): the pull moves its SharedValues, the store's rect (rects()) only at the release
  const frameHeight = async () => (await boxOf(card(page, NOTE))).height;
  const h0 = await frameHeight();
  const from = centre(await boxOf(pill(page, NOTE, 'width')));
  const samples: number[] = [];
  if (!touch) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 5; i++) {
      await page.mouse.move(from.x + 8 * i, from.y);
      await page.waitForTimeout(16);
    }
    for (let i = 0; i < 20; i++) {
      samples.push(await frameHeight());
      await page.waitForTimeout(30);
    }
    await page.mouse.up();
  } else {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...from, id: 1 }] });
      for (let i = 1; i <= 5; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + 8 * i, y: from.y, id: 1 }] });
        await page.waitForTimeout(16);
      }
      for (let i = 0; i < 20; i++) {
        samples.push(await frameHeight());
        await page.waitForTimeout(30);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
  }
  expect(Math.min(...samples), 'held: the height stays (no jump to an estimate)').toBeGreaterThanOrEqual(h0 - 2);
  expect(Math.max(...samples)).toBeLessThanOrEqual(h0 + 2);
  // r14-gl5 Sammelrunde (PW-10, SYNTHESE S15 „nach dem Loslassen mindestens zwei Zwischenhöhen“): after the release the height
  // changes at most once – from the held height straight to the text's measured height at the new width, no estimate between
  const after: number[] = [];
  for (let i = 0; i < 24; i++) {
    after.push(Math.round(await frameHeight()));
    await page.waitForTimeout(25);
  }
  const steps = after.filter((v, i) => i > 0 && Math.abs(v - after[i - 1]) > 1).length + (Math.abs(after[0] - h0) > 1 ? 1 : 0);
  expect(steps, `after the release at most one change of the height: ${JSON.stringify(after)} (held ${h0})`).toBeLessThanOrEqual(1);
}

/**
 * R14-GL6-B9 (Sammelrunde r14-gl5; GP-20, one resizeCard with undo per pull): a pull at a pill while the note is written keeps the
 * writing (R14-GL6-B4) – the next Strg+Z takes the size back and leaves the typed text; once typed again Strg+Z is the text's.
 */
async function b9UndoAfterPullWhileWriting(page: Page): Promise<void> {
  await openAt100(page);
  await choose(page, NOTE, false);
  await writeChosen(page, NOTE, false);
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' abc');
  await page.waitForTimeout(400);
  const typed = await fieldText(page);
  const w0 = (await stored(page, NOTE))!.width;
  await pressAlong(page, centre(await boxOf(pill(page, NOTE, 'width'))), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => ({ x: 8 * i, y: 0 })), false);
  await expect.poll(async () => (await stored(page, NOTE))?.width, { message: 'the pull wrote a wider card' }).toBeGreaterThan(w0);
  await expect(field(page), 'the writing goes on after the pull').toBeFocused();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await stored(page, NOTE))?.width, { message: 'Strg+Z takes the size back' }).toBe(w0);
  expect(await fieldText(page), 'the typed text stays').toBe(typed);
  expect((await editing(page))?.id, 'still written').toBe(NOTE);
  // typed since: Strg+Z belongs to the text again
  await page.keyboard.type('d');
  await expect.poll(() => fieldText(page)).toBe(`${typed}d`);
  await page.keyboard.press('Control+z');
  await expect.poll(() => fieldText(page), { message: 'Strg+Z after typing takes the text back' }).toBe(typed);
  expect((await stored(page, NOTE))?.width).toBe(w0);
}

/**
 * GP3 (Gebrauchsprobe 1.1-GL, GP-19, iPad quer): a note pulled long down to the toast's height – the toast „Kartengröße geändert ·
 * Rückgängig“ keeps clear of the card (beside it or above it, core/layout/toastClear), so a tap on the card's lower part writes in
 * it and undoes nothing; the text typed then stays. Before, the toast lay over the card's foot, the tap hit „Rückgängig“ and the
 * size went back, the typed text went nowhere.
 */
async function gp3ToastClearOfPulledNote(page: Page): Promise<void> {
  await openAt100(page);
  const v = page.viewportSize()!;
  // the note in the middle across, as in the probe (x 590 … 832 at 1180): under the toast's usual place, centred above the foot
  const n = await boxOf(card(page, NOTE));
  await openCanvasAt(page, { x: Math.round(n.x + n.width / 2 - v.width / 2), y: 0, zoom: 1 }, 6);
  await choose(page, NOTE, true);
  const c0 = await boxOf(card(page, NOTE));
  expect(Math.abs(c0.x + c0.width / 2 - v.width / 2), 'the note in the middle across').toBeLessThanOrEqual(2);
  // the foot down to 75 px above the window's bottom (just above the tools' island): through the toast's usual place (82 px above
  // the bottom, 47 high), as in the probe (the card's foot at 752 of 820)
  const pull = v.height - 75 - (c0.y + c0.height);
  await pressAlong(page, centre(await boxOf(pill(page, NOTE, 'height'))), [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ x: 0, y: (pull * i) / 8 })), true);
  await expect.poll(async () => (await stored(page, NOTE))?.height, { message: 'the pull set the height' }).toBeGreaterThan(c0.height + pull / 2);
  const fixed = (await stored(page, NOTE))!.height!;
  const undo = page.getByRole('button', { name: 'Rückgängig', exact: true });
  await expect(undo, 'the size toast with its undo').toBeVisible();
  // the toast stands (opacity 1 once measured and placed) – then neither it nor its button may overlap the card
  await expect.poll(() => undo.evaluate((el) => Number(getComputedStyle(el.closest('[data-toast]')?.parentElement ?? el).opacity))).toBe(1);
  const c = await boxOf(card(page, NOTE));
  const t = await boxOf(page.locator('[data-toast="inverse"]').first());
  // the replay holds: the toast's usual place (centred, 82 px above the foot) would lie over the card's foot
  const usual = { x: (v.width - t.width) / 2, y: v.height - 82 - t.height, width: t.width, height: t.height };
  expect(usual.x < c.x + c.width && c.x < usual.x + usual.width && usual.y < c.y + c.height && c.y < usual.y + usual.height, 'at its usual place the toast would cover the card').toBe(true);
  const meets = t.x < c.x + c.width && c.x < t.x + t.width && t.y < c.y + c.height && c.y < t.y + t.height;
  expect(meets, `the toast (${Math.round(t.x)},${Math.round(t.y)} ${Math.round(t.width)}×${Math.round(t.height)}) keeps clear of the card (${Math.round(c.x)},${Math.round(c.y)} ${Math.round(c.width)}×${Math.round(c.height)})`).toBe(false);
  expect(t.y + t.height, 'the toast whole in the window').toBeLessThanOrEqual(v.height);
  // a tap on the card's lower part (where the toast lay before) writes in it, nothing is undone
  await page.waitForTimeout(600);
  await fingerTap(page, { x: c.x + c.width / 2, y: c.y + c.height - 30 });
  await expect(field(page)).toBeFocused();
  await expect.poll(async () => (await editing(page))?.id).toBe(NOTE);
  expect((await stored(page, NOTE))?.height, 'the size stays (no undo)').toBe(fixed);
  await expect(page.getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: 'Wiederholen', exact: true }), 'nothing undone: nothing to redo').toBeDisabled();
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' GP3');
  await expect.poll(() => fieldText(page), { message: 'the typed text lands in the note' }).toMatch(/ GP3$/);
}

// ------------------------------------------------------------------------------------------------------------ the projects

const CASES: [string, (page: Page, touch: boolean) => Promise<void>][] = [
  ['S10 (PW-6): the bottom pill is there while a note is written, also at a new note', s10PillWhileWriting],
  ['S11 (PW-7): a pull of the right pill there and back leaves the card as it was, its text not cut', s11NoNetChange],
  ['S12 (PW-8): a press with a jiggle on a pill changes nothing; the reset double tap takes a jiggle; at the touch a tap on the bottom band writes', s12Jiggle],
  ['S14 (PW-9): a note with a fixed height whose text does not fit shows „Ganz zeigen“', s14FixedHeightCut],
  ['S14b (R14-GL6-G6, G3): a note at 96 px – a small fade, its first line whole; written in, it scrolls without a bar and fades while more lies below', s14bSmallFixedNote],
];

/**
 * S16 (R14-GL6-B1, found in GL6 while R13-U3-B6 was brought up to E27): a finger that rests on the bottom pill before it pulls
 * (MENU_HOLD_MS, 450 ms) – the pill lies outside the card – sets the height, twice in a row, and opens no menu. Before, the
 * surface's hold took the rest as a hold on free space (its menu, r14-pt) and the pull did nothing. With a quick pull and the mouse
 * the same.
 */
async function s16RestThenPull(page: Page, touch: boolean, rest: number): Promise<void> {
  await openAt100(page);
  await choose(page, NOTE, touch);
  const h0 = (await boxOf(card(page, NOTE))).height;
  for (const n of [1, 2]) {
    await page.waitForTimeout(500);
    const p = centre(await boxOf(pill(page, NOTE, 'height')));
    if (touch) {
      const cdp = await page.context().newCDPSession(page);
      try {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
        await page.waitForTimeout(rest);
        for (const dy of [10, 20, 30]) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: p.x, y: p.y + dy, id: 1 }] });
          await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } finally {
        await cdp.detach();
      }
    } else {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.waitForTimeout(rest);
      for (const dy of [10, 20, 30]) await page.mouse.move(p.x, p.y + dy);
      await page.mouse.up();
    }
    await expect.poll(async () => (await stored(page, NOTE))?.height, { message: `pull ${n}: 30 px more` }).toBeCloseTo(h0 + 30 * n, -0.5);
    await expect(page.getByRole('menu'), `pull ${n}: no menu of the free area`).toHaveCount(0);
  }
}

/** S15 (PW-10; built in the Sammelrunde r14-gl5 of the Los, an expected failure until then). */
function s15(touch: boolean) {
  test('S15 (PW-10): while the right pill is pulled and held the height stays, after the release it changes at most once', async ({ page }) => {
    await s15HeightWhileWidth(page, touch);
  });
}

test.describe('Pinnwand Kartengröße (r14-gl6), Maus 1440', { tag: ['@desktop', '@pinnwand'] }, () => {
  for (const [title, run] of CASES) test(title, ({ page }) => run(page, false));
  s15(false);
  test('S16 (R14-GL6-B1, mouse): two pulls of the bottom pill in a row, the button held 450 ms first, both set the height', ({ page }) => s16RestThenPull(page, false, 450));
  test('R14-GL6-B9: Strg+Z right after a pull while writing takes the size back, the typed text stays', ({ page }) => b9UndoAfterPullWhileWriting(page));
});

const S13 = 'S13 (PW-11): a pull cancelled by the system (touchCancel) stores nothing';

test.describe('Pinnwand Kartengröße (r14-gl6), Touch 820 × 1180', { tag: ['@ipad', '@pinnwand'] }, () => {
  for (const [title, run] of CASES) test(title, ({ page }) => run(page, true));
  test(S13, ({ page }) => s13Cancel(page));
  s15(true);
  test('S16 (R14-GL6-B1): a finger resting 450 ms on the bottom pill, then pulling, sets the height – twice in a row, no menu', ({ page }) => s16RestThenPull(page, true, 450));
  test('S16b (R14-GL6-B1): a quick pull of the bottom pill twice in a row sets the height', ({ page }) => s16RestThenPull(page, true, 0));
});

test.describe('Pinnwand Kartengröße (r14-gl6), Touch 1180 × 820', { tag: ['@ipad', '@pinnwand'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  for (const [title, run] of CASES) test(title, ({ page }) => run(page, true));
  test(S13, ({ page }) => s13Cancel(page));
  s15(true);
  test('GP3 (GP-19): the size toast keeps clear of a note pulled long, a tap on its foot writes in it and undoes nothing', ({ page }) => gp3ToastClearOfPulledNote(page));
});
