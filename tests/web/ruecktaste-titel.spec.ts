// N421 (2026-12-17, iPad-Web 1.0.10
// 
//): in an open title the Rücktaste is the text's – it deletes a character, one after another, down to
// the empty title and on it, and never asks „„…“ löschen?“. Entf still asks while the title is only ready (N061 V331
//). The rule: core/layout/titlePress titleKeyAction.
// The keyboard's delete key arrives as a keydown „Backspace“ in the focused title field (as Playwright's keyboard sends it).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, onScreen, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const question = (page: Page) => page.locator('[data-confirm="item"]');

/** One finger over CDP: down, a short hold, up (a tap at the touch). */
async function tap(page: Page, at: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(50);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** The focused title field: the item it belongs to (its card or block, else the calendar's detail card), its text and caret. */
function focused(page: Page): Promise<{ in: string | null; tag: string; value: string; start: number; end: number }> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLTextAreaElement | null;
    const owner = el?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? el?.closest('[data-detailcard]')?.getAttribute('data-detailcard') ?? null;
    return { in: owner, tag: el?.tagName ?? '', value: el?.value ?? '', start: el?.selectionStart ?? -1, end: el?.selectionEnd ?? -1 };
  });
}

/** Rücktaste after Rücktaste down to the empty title and once more on it: never the question, one character less each time. */
async function deleteDownToEmpty(page: Page, id: string, title: string): Promise<void> {
  for (let left = title.length - 1; left >= 0; left--) {
    await page.keyboard.press('Backspace');
    await expect(question(page), `${id}: no question at ${left} characters`).toHaveCount(0);
    expect((await focused(page)).value, `${id}: one character less`).toBe(title.slice(0, left));
  }
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  await expect(question(page), `${id}: no question on the empty title`).toHaveCount(0);
  const f = await focused(page);
  expect([f.in, f.tag, f.value], `${id}: the empty title still writes`).toEqual([id, 'TEXTAREA', '']);
}

/** A card of the board fully in view and not covered, not done, its title at least 6 characters. */
async function boardCard(page: Page): Promise<{ id: string; title: string; card: Locator }> {
  const c = await page.evaluate(() => {
    const list = [...document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        const title = (e.querySelector('[data-cardtitle]')?.textContent ?? '').replace(/\u00ad/g, '');
        return r.width > 0 && r.top > 200 && r.bottom < innerHeight - 160 && r.left > 0 && r.right < innerWidth - 20 && !!at && e.contains(at) && !/, erledigt/.test(e.getAttribute('aria-label') ?? '') && title.length >= 6;
      })
      .map((e) => {
        const r = e.getBoundingClientRect();
        return { id: e.getAttribute('data-itemid') ?? '', x: r.x, y: r.y, h: r.height, title: (e.querySelector('[data-cardtitle]')?.textContent ?? '').replace(/\u00ad/g, '') };
      });
    return list[0] ?? null;
  });
  expect(c, 'a card in view').toBeTruthy();
  return { id: c!.id, title: c!.title, card: page.locator(`${SCENE} [data-itemid="${c!.id}"]`) };
}

/**
 * Taps the card's rim (the bottom padding near its left edge: no text, no checkbox, no grip) until its title opens in the card
 * (a tap lost while the board still lays itself out under load is no part of this rule: up to three taps), then waits until the
 * details stand beside it.
 */
async function openTitle(page: Page, card: Locator, id: string): Promise<void> {
  // the title field of this card has the focus (after Esc the card itself may keep it: that is no open title)
  const open = async (): Promise<boolean> => {
    const f = await focused(page);
    return f.in === id && f.tag === 'TEXTAREA';
  };
  for (let i = 0; i < 3 && !(await open()); i++) {
    const b = await boxOf(card);
    await tap(page, { x: b.x + 10, y: b.y + b.height - 3 });
    await expect.poll(open, { timeout: 4000 }).toBe(true).catch(() => undefined);
  }
  expect(await open(), 'the title opens in the card').toBe(true);
  await page.waitForTimeout(500);
}

test.describe('N421 Rücktaste im offenen Titel – Board, iPad hoch (Touch)', { tag: ['@ipad', '@board', '@details'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('a tap on a card opens its title: the Rücktaste deletes characters down to the empty title and on it – never the question; Esc gives the title back', async ({ page }) => {
    await gotoReady(page, '/');
    const c = await boardCard(page);
    await openTitle(page, c.card, c.id);
    expect(await focused(page)).toMatchObject({ tag: 'TEXTAREA', value: c.title, start: c.title.length, end: c.title.length });
    // the first press right after the tap (the title ready, the caret at the end): a character goes, no question
    await deleteDownToEmpty(page, c.id, c.title);
    await expect(c.card, 'the element is still there').toHaveCount(1);
    // Esc gives the start back: the title stands as before
    await page.keyboard.press('Escape');
    await expect(c.card.locator('textarea')).toHaveCount(0);
    await expect(c.card.locator('[data-cardtitle]').first()).toHaveText(c.title);
  });

  test('typing first, then the Rücktaste once and several times: characters go, no question; Entf on a ready title still asks (V331)', async ({ page }) => {
    await gotoReady(page, '/');
    const c = await boardCard(page);
    await openTitle(page, c.card, c.id);
    await page.keyboard.type('abc');
    await page.keyboard.press('Backspace');
    await expect(question(page)).toHaveCount(0);
    expect((await focused(page)).value).toBe(`${c.title}ab`);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await expect(question(page)).toHaveCount(0);
    expect((await focused(page)).value).toBe(c.title.slice(0, -1));
    // a held Rücktaste deletes on (the repeats are the text's too)
    await page.keyboard.down('Backspace');
    for (let i = 0; i < 2; i++) {
      await page.waitForTimeout(35);
      await page.keyboard.down('Backspace');
    }
    await page.keyboard.up('Backspace');
    await expect(question(page)).toHaveCount(0);
    expect((await focused(page)).value).toBe(c.title.slice(0, -4));
    await page.keyboard.press('Escape');
    await expect(c.card.locator('[data-cardtitle]').first()).toHaveText(c.title);
    // V331: a tap on the card again, then Entf (a hardware keyboard's key): the question, the title keeps every letter
    await openTitle(page, c.card, c.id);
    await page.keyboard.press('Delete');
    await expect(question(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    expect((await focused(page)).value).toBe(c.title);
  });
});

test.describe('N421 Rücktaste im offenen Titel – Kalender, iPad hoch (Touch)', { tag: ['@ipad', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  test('a tap on a block opens its title: the Rücktaste deletes characters down to the empty title and on it – never the question', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const blk = await onScreen(page.locator(`${SCENE} [data-calpage="current"] [data-itemid]`), { inset: { top: 220, bottom: 40, right: 20 } });
    const id = (await blk.getAttribute('data-itemid'))!;
    const b = await boxOf(blk);
    const at = { x: b.x + Math.min(24, b.width / 3), y: b.y + Math.min(10, b.height / 2) };
    // the first tap may show the handles only: tap again until the title opens (in the block or in the head of its detail card –
    // both are the same title field, InlineTitle)
    for (let i = 0; i < 3 && (await focused(page)).in !== id; i++) {
      await tap(page, at);
      await page.waitForTimeout(700);
    }
    const f = await focused(page);
    expect([f.in, f.tag], 'the title opens').toEqual([id, 'TEXTAREA']);
    expect([f.start, f.end], 'the caret at the end').toEqual([f.value.length, f.value.length]);
    await deleteDownToEmpty(page, id, f.value);
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-itemid="${id}"]`).first(), 'the block is still there').toBeVisible();
  });
});
