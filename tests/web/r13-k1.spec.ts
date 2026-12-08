// Paket r13-k1 – Titel wächst beim Tippen (Auftrag runde13-kleinpaket, Paket K1; Robin N093 „wenn multiline bitte eifnach die box
// nach unten wachsen lassen“, K-E1, Befund BOARD-1). Geprüft im Browser, Maus 1440 × 900, iPad hoch (Touch) und Handy 390 × 844:
// - Board: 120 Zeichen getippt und 300 eingefügt – das Kasterl wächst nach unten, das Feld scrollt nicht (scrollHeight =
//   clientHeight), keine Zeile ist abgeschnitten, die Kasterl darüber bleiben stehen; beim Speichern springt die Höhe in keinem
//   Frame (± 1 px). Render-Probe: ohne Zeilenwechsel rendern nur das Feld und der gespiegelte Titel der Details, mit Zeilenwechsel
//   rechnet das Board genau einmal neu (Gegenfall im selben Lauf).
// - Details (Leiste, Handy-Seite item/[id]): das Titelfeld bricht um und wächst (weder senkrecht noch seitwärts ein Scrollen), in
//   Ruhe steht der ganze Titel; die Höhe vor und nach dem Speichern ist gleich.
// - Pinnwand-Karte und Detailkarte (im Web schon gebaut, hier festgehalten): Feld ohne Scrollen, die Karte wächst mit, gleiche
//   Höhe nach dem Speichern.
// - Kalender-Block: der Block behält seine Zeithöhe, das Feld wächst als Überlage nach unten (auch unter der Ganztägig-Zeile über
//   dem Tageskörper); nach dem Speichern gilt die Zeitgeometrie.
// - Eingabe überall: höchstens 120 Zeichen, ein eingefügter Zeilenumbruch wird ein Leerzeichen.

import type { Locator, Page } from '@playwright/test';

import { TITLE_MAX_CHARS } from '../../src/core/domain/limits';
import { titleInput } from '../../src/core/layout/titleDraft';
import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, installRenderCounter, openCanvasAt, type Point, readRenderCount, SEED_ITEM, startRenderCount, test } from './fixtures';
import { boardPanelRight } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
/** Words to type: more than 120 characters together with any seed title. */
const WORDS = ' und danach gleich die Hausverwaltung wegen der Heizung im Stiegenhaus anrufen, dann den Zahnarzt auf Montag verschieben und Anna schreiben';
/** 300 characters with line breaks, as if pasted from a mail. */
const PASTE = Array.from({ length: 20 }, (_, i) => `Zeile ${String(i + 1).padStart(2, '0')} Text`).join('\n').padEnd(300, ' x').slice(0, 300);
/** R13-K1-B1: a shopping list with blank lines, as pasted from a note (Robin N093 „text reinballert“). */
const LIST = ['Einkauf', 'Milch', 'Brot', 'Eier', 'Käse', 'Äpfel', 'Nudeln', 'Reis', 'Tee', 'Salz', 'Öl', 'Mehl', 'Honig', 'Senf', 'Zimt', 'Kaffee', 'Butter', 'Sahne', 'Joghurt'].join('\n\n');
/** R13-K1-B1: words typed with two spaces between them. */
const DOUBLE_SPACED = ['Milch', 'Brot', 'Eier', 'Käse', 'Äpfel', 'Nudeln', 'Reis', 'Tee', 'Salz', 'Öl', 'Mehl', 'Honig', 'Senf', 'Zimt', 'Kaffee', 'Butter'].join('  ');

interface FieldMetrics {
  value: string;
  scrollHeight: number;
  clientHeight: number;
  scrollWidth: number;
  clientWidth: number;
  scrollTop: number;
}

async function metrics(field: Locator): Promise<FieldMetrics> {
  return field.evaluate((el) => {
    const t = el as HTMLTextAreaElement;
    return { value: t.value, scrollHeight: t.scrollHeight, clientHeight: t.clientHeight, scrollWidth: t.scrollWidth, clientWidth: t.clientWidth, scrollTop: t.scrollTop };
  });
}

/** The field shows every line: nothing to scroll down (and, where asked, nothing sideways). */
async function expectNoScroll(field: Locator, sideways = false): Promise<FieldMetrics> {
  const m = await metrics(field);
  expect(m.scrollHeight, `no scroll field: scrollHeight ${m.scrollHeight} = clientHeight ${m.clientHeight}`).toBeLessThanOrEqual(m.clientHeight + 1);
  expect(m.scrollTop, 'the first line stays in view').toBe(0);
  if (sideways) expect(m.scrollWidth, `no sideways scroll: scrollWidth ${m.scrollWidth} = clientWidth ${m.clientWidth}`).toBeLessThanOrEqual(m.clientWidth + 1);
  return m;
}

/** The typed text as the field takes it: at most 120 characters. */
const cut = (text: string) => Array.from(text).slice(0, TITLE_MAX_CHARS).join('');

/** From now on the height of `selector`'s element in every frame (until readFrames). */
async function recordFrames(page: Page, selector: string): Promise<void> {
  await page.evaluate((sel) => {
    const w = window as unknown as { __k1Frames: number[]; __k1On: boolean };
    w.__k1Frames = [];
    w.__k1On = true;
    const step = () => {
      if (!w.__k1On) return;
      const el = document.querySelector(sel);
      if (el) w.__k1Frames.push(Math.round(el.getBoundingClientRect().height * 10) / 10);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, selector);
}
async function readFrames(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __k1Frames: number[]; __k1On: boolean };
    w.__k1On = false;
    return w.__k1Frames;
  });
}

/** From now on, in every frame: how far the field `selector` could scroll down, and its scroll offset (until readFieldFrames). */
async function recordField(page: Page, selector: string): Promise<void> {
  await page.evaluate((sel) => {
    const w = window as unknown as { __k1Field: { over: number; top: number; frames: number; at: string }; __k1FieldOn: boolean };
    w.__k1Field = { over: 0, top: 0, frames: 0, at: '' };
    w.__k1FieldOn = true;
    const step = () => {
      if (!w.__k1FieldOn) return;
      const t = document.querySelector(sel) as HTMLTextAreaElement | null;
      if (t) {
        const over = t.scrollHeight - t.clientHeight;
        if (over > w.__k1Field.over || t.scrollTop > w.__k1Field.top) w.__k1Field.at = t.value;
        w.__k1Field.over = Math.max(w.__k1Field.over, over);
        w.__k1Field.top = Math.max(w.__k1Field.top, t.scrollTop);
        w.__k1Field.frames++;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, selector);
}
async function readFieldFrames(page: Page): Promise<{ over: number; top: number; frames: number; at: string }> {
  return page.evaluate(() => {
    const w = window as unknown as { __k1Field: { over: number; top: number; frames: number; at: string }; __k1FieldOn: boolean };
    w.__k1FieldOn = false;
    return w.__k1Field;
  });
}

/** What lies at each line of the field (elementFromPoint at its middle, `dx` from its left): the field itself, or which card. */
async function linesOnTop(page: Page, field: Locator, dx = 12): Promise<{ line: number; own: boolean; under: boolean }[]> {
  const fb = await boxOf(field);
  const lh = await field.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
  const n = Math.round(fb.height / lh);
  return page.evaluate(
    ({ x, y, lh, n }) => {
      const out: { line: number; own: boolean; under: boolean }[] = [];
      const self = document.querySelector('[data-tabscene="active"] [data-cardtitlefield]')?.closest('[data-canvascard]');
      for (let i = 0; i < n; i++) {
        const py = y + i * lh + lh / 2;
        const el = document.elementFromPoint(x, py);
        // another card's box holds this point: there the field would lie under it if it were not on top
        const under = [...document.querySelectorAll('[data-tabscene="active"] [data-canvascard]')].some((c) => {
          if (c === self) return false;
          const r = c.getBoundingClientRect();
          return x >= r.left && x <= r.right && py >= r.top && py <= r.bottom;
        });
        out.push({ line: i + 1, own: !!el?.closest('[data-cardtitlefield]'), under });
      }
      return out;
    },
    { x: fb.x + dx, y: fb.y, lh, n },
  );
}

// ---------- board ----------

interface CardInfo {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
}

/** Cards fully in view and not covered, not done, shortest title first; `rightGap`: their right edge that far from the window's. */
async function cardsInView(page: Page, opts: { minX?: number; rightGap?: number } = {}): Promise<CardInfo[]> {
  const list = await page.evaluate(
    ({ minX, rightGap }) =>
      [...document.querySelectorAll('[data-tabscene="active"] [data-itemid][data-inline="1"]')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return r.width > 0 && r.top > 180 && r.bottom < innerHeight - 260 && r.left > minX && r.right < innerWidth - rightGap && !!at && e.contains(at) && !/, erledigt/.test(e.getAttribute('aria-label') ?? '');
        })
        .map((e) => {
          const r = e.getBoundingClientRect();
          return { id: e.getAttribute('data-itemid') ?? '', x: r.x, y: r.y, w: r.width, h: r.height, title: e.querySelector('[data-cardtitle]')?.textContent ?? '' };
        }),
    { minX: opts.minX ?? 0, rightGap: opts.rightGap ?? 20 },
  );
  return list.sort((a, b) => a.title.length - b.title.length);
}

const card = (page: Page, id: string) => page.locator(`${SCENE} [data-itemid="${id}"]`);
const cardField = (page: Page, id: string) => card(page, id).locator('textarea');
const detailsTitle = (page: Page) => page.locator('[data-panel="details"] [aria-label^="Titel ändern"]');
const detailsField = (page: Page) => page.locator('[data-panel="details"] textarea[aria-label="Titel"]');
/** The bottom padding of a card near its left edge: no text, no checkbox. */
const rim = (c: { x: number; y: number; h: number }): Point => ({ x: c.x + 10, y: c.y + c.h - 4 });

/** Boxes of the other cards in view (to see that nothing above moved). */
async function otherBoxes(page: Page, except: string): Promise<Map<string, { x: number; y: number; h: number }>> {
  const list = await cardsInView(page);
  return new Map(list.filter((k) => k.id !== except).map((k) => [k.id, { x: k.x, y: k.y, h: k.h }]));
}

test.describe('r13-k1 Titel wächst beim Tippen – Board, Maus 1440', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('typing 120 characters grows the card downward: no scroll field, no line cut, the cards above stay, no jump at the save', async ({ page }) => {
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(rim(c).x, rim(c).y);
    const f = cardField(page, c.id);
    await expect(f).toBeFocused();
    await page.waitForTimeout(600);
    const start = await boxOf(card(page, c.id));
    const before = await otherBoxes(page, c.id);
    await page.keyboard.type(WORDS);
    await page.waitForTimeout(300);
    const m = await expectNoScroll(f);
    expect(m.value, 'at most 120 characters').toBe(cut(c.title + WORDS));
    const grown = await boxOf(card(page, c.id));
    expect(grown.height, 'the card grew with the lines').toBeGreaterThan(start.height + 30);
    expect(grown.y, 'it grows downward, its top stays').toBeCloseTo(start.y, 0);
    const fb = await boxOf(f);
    expect(fb.y + fb.height, 'no line below the card’s edge').toBeLessThanOrEqual(grown.y + grown.height + 0.5);
    // the cards above (and beside) stay where they were; those below make room
    const after = await otherBoxes(page, c.id);
    for (const [id, b] of before) {
      const a = after.get(id);
      if (!a || b.y + b.h > start.y) continue;
      expect(Math.abs(a.y - b.y), `card ${id} above stays`).toBeLessThanOrEqual(0.5);
    }
    // the save: the same height in every frame
    await recordFrames(page, `${SCENE} [data-itemid="${c.id}"]`);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await page.waitForTimeout(700);
    const frames = await readFrames(page);
    expect(frames.length).toBeGreaterThan(10);
    expect(Math.max(...frames) - Math.min(...frames), `card height per frame at the save: ${[...new Set(frames)].join(', ')}`).toBeLessThanOrEqual(1);
    const rest = await boxOf(card(page, c.id));
    expect(Math.abs(rest.height - grown.height), 'the same height at rest').toBeLessThanOrEqual(1);
    await expect(card(page, c.id).locator('[data-cardtitle]')).toHaveText(m.value.replace(/\s+/g, ' ').trim());
  });

  test('300 pasted characters with line breaks: 120 stay, each break a space, the field without scrolling; Esc gives the old height back', async ({ page }) => {
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(rim(c).x, rim(c).y);
    const f = cardField(page, c.id);
    await expect(f).toBeFocused();
    await page.waitForTimeout(500);
    const start = await boxOf(card(page, c.id));
    // writing first (a typed character), then the whole title marked and replaced by the paste
    await page.keyboard.type('x');
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(PASTE);
    await page.waitForTimeout(300);
    const m = await expectNoScroll(f);
    expect(m.value).toBe(titleInput(PASTE));
    expect(m.value).toHaveLength(TITLE_MAX_CHARS);
    expect(m.value).not.toContain('\n');
    expect(m.value.startsWith('Zeile 01 Text Zeile 02 Text'), 'the words stay apart').toBe(true);
    expect(await f.evaluate((el) => (el as HTMLTextAreaElement).selectionStart), 'the caret stays at the end of the paste').toBe(TITLE_MAX_CHARS);
    expect((await boxOf(card(page, c.id))).height).toBeGreaterThan(start.height + 30);
    // Esc discards: the card has its old height again
    await page.keyboard.press('Escape');
    await expect(f).toHaveCount(0);
    await page.waitForTimeout(700);
    expect(Math.abs((await boxOf(card(page, c.id))).height - start.height)).toBeLessThanOrEqual(1);
    await expect(card(page, c.id).locator('[data-cardtitle]')).toHaveText(c.title);
  });

  test('R13-K1-B1: a pasted list with blank lines – each run of breaks one space, the field without scrolling, the same height after Enter', async ({ page }) => {
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(rim(c).x, rim(c).y);
    const f = cardField(page, c.id);
    await expect(f).toBeFocused();
    await page.waitForTimeout(500);
    const start = await boxOf(card(page, c.id));
    await page.keyboard.type('x');
    await page.keyboard.press('Control+a');
    await recordField(page, `${SCENE} [data-itemid="${c.id}"] textarea`);
    await page.keyboard.insertText(LIST);
    await page.waitForTimeout(300);
    const m = await expectNoScroll(f);
    const seen = await readFieldFrames(page);
    expect(seen.frames).toBeGreaterThan(5);
    expect(seen.over, `no frame with a scroll field (at „${seen.at}“)`).toBeLessThanOrEqual(1);
    expect(seen.top, 'the first line never scrolled away').toBe(0);
    expect(m.value, 'one space for each blank line').toBe(LIST.replace(/\n+/g, ' '));
    expect(m.value).not.toContain('  ');
    const grown = await boxOf(card(page, c.id));
    expect(grown.height, 'the card grew with the lines').toBeGreaterThan(start.height + 30);
    const fb = await boxOf(f);
    expect(fb.y + fb.height, 'no line below the card’s edge').toBeLessThanOrEqual(grown.y + grown.height + 0.5);
    await recordFrames(page, `${SCENE} [data-itemid="${c.id}"]`);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await page.waitForTimeout(700);
    const frames = await readFrames(page);
    expect(Math.max(...frames) - Math.min(...frames), `card height per frame at the save: ${[...new Set(frames)].join(', ')}`).toBeLessThanOrEqual(1);
    await expect(card(page, c.id).locator('[data-cardtitle]')).toHaveText(m.value);
  });

  test('R13-K1-B1: words typed with two spaces between them – in no frame a scroll field (the layout counts the lines the field shows)', async ({ page }) => {
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(rim(c).x, rim(c).y);
    const f = cardField(page, c.id);
    await expect(f).toBeFocused();
    await page.waitForTimeout(500);
    await page.keyboard.type('x');
    await page.keyboard.press('Control+a');
    await recordField(page, `${SCENE} [data-itemid="${c.id}"] textarea`);
    await page.keyboard.type(DOUBLE_SPACED, { delay: 15 });
    await page.waitForTimeout(300);
    const seen = await readFieldFrames(page);
    expect(seen.frames, 'frames recorded while typing').toBeGreaterThan(50);
    expect(seen.over, `no frame with a scroll field (at „${seen.at}“)`).toBeLessThanOrEqual(1);
    expect(seen.top, 'the first line never scrolled away').toBe(0);
    const m = await expectNoScroll(f);
    expect(m.value, 'the spaces stay as typed until the save').toBe(DOUBLE_SPACED);
    const fb = await boxOf(f);
    const grown = await boxOf(card(page, c.id));
    expect(fb.y + fb.height).toBeLessThanOrEqual(grown.y + grown.height + 0.5);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    // the save collapses them (the card may lose the line the spaces took)
    await expect(card(page, c.id).locator('[data-cardtitle]')).toHaveText(DOUBLE_SPACED.replace(/ {2}/g, ' '));
  });

  test('render probe: a keystroke without a new line renders only the field and the details’ title; a new line lays out once (counter case)', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'Inspector', 'LiveTitleField']);
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(rim(c).x, rim(c).y);
    const f = cardField(page, c.id);
    await expect(f).toBeFocused();
    await page.keyboard.type('x');
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Arzt');
    await page.waitForTimeout(700);
    const one = await boxOf(card(page, c.id));
    await startRenderCount(page);
    await page.keyboard.type(' an', { delay: 40 });
    await expect(detailsTitle(page)).toHaveText('Arzt an');
    await page.waitForTimeout(250);
    const n = await readRenderCount(page);
    expect(n.Board ?? 0, 'Board').toBe(0);
    expect(n.WeekRowImpl ?? 0, 'WeekRow').toBe(0);
    expect(n.CardImpl ?? 0, 'Card').toBe(0);
    expect(n.Inspector ?? 0, 'the whole details').toBe(0);
    expect(n.LiveTitleField ?? 0, 'the details’ title, once per keystroke').toBeGreaterThanOrEqual(3);
    // counter case: one input that wraps into further lines – the board lays out exactly once
    await startRenderCount(page);
    await page.keyboard.insertText('rufen wegen der Heizung im Stiegenhaus und danach beim Zahnarzt');
    await page.waitForTimeout(300);
    const m = await readRenderCount(page);
    expect(m.Board ?? 0, 'one new layout for the new lines').toBe(1);
    expect(m.LiveTitleField ?? 0).toBeGreaterThanOrEqual(1);
    expect((await boxOf(card(page, c.id))).height, 'the card grew').toBeGreaterThan(one.height + 15);
    await expectNoScroll(f);
  });

  test('details: the title field wraps and grows (no scrolling down or sideways), at rest the whole title; the same height after Enter', async ({ page }) => {
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(rim(c).x, rim(c).y);
    await expect(cardField(page, c.id)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(cardField(page, c.id)).toHaveCount(0);
    const oneLine = await boxOf(detailsTitle(page).locator('xpath=..'));
    await detailsTitle(page).click();
    const f = detailsField(page);
    await expect(f).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(WORDS);
    await page.waitForTimeout(200);
    const m = await expectNoScroll(f, true);
    expect(m.value).toBe(cut(c.title + WORDS));
    const editing = await boxOf(f.locator('xpath=..'));
    expect(editing.height, 'the field grew with its lines').toBeGreaterThan(oneLine.height + 40);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    const restText = detailsTitle(page).locator('div[dir], div').first();
    const rest = await boxOf(detailsTitle(page).locator('xpath=..'));
    expect(Math.abs(rest.height - editing.height), `edit ${editing.height} / rest ${rest.height}`).toBeLessThanOrEqual(1);
    // the whole title at rest: no clamp, every line drawn
    await expect(detailsTitle(page)).toHaveText(m.value.trim());
    const clipped = await restText.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
    expect(clipped, 'the title at rest is not cut').toBe(false);
    // 300 pasted in the details: 120, breaks as spaces
    await detailsTitle(page).click();
    await expect(f).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(PASTE);
    const p = await expectNoScroll(f, true);
    expect(p.value).toBe(titleInput(PASTE));
    await page.keyboard.press('Escape');
  });

  test('R13-K1-B3: the details save a pasted list with blank lines and typed double spaces as the card does – one space each', async ({ page }) => {
    await gotoReady(page, '/');
    const c = (await cardsInView(page))[0];
    await page.mouse.click(rim(c).x, rim(c).y);
    await expect(cardField(page, c.id)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(cardField(page, c.id)).toHaveCount(0);
    await detailsTitle(page).click();
    const f = detailsField(page);
    await expect(f).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('Einkauf\n\nMilch\n\nBrot');
    await page.keyboard.type('  Tee');
    const m = await expectNoScroll(f, true);
    expect(m.value, 'the blank lines one space each, the typed spaces as typed').toBe('Einkauf Milch Brot  Tee');
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await expect(detailsTitle(page)).toHaveText('Einkauf Milch Brot Tee');
    await expect(card(page, c.id).locator('[data-cardtitle]')).toHaveText('Einkauf Milch Brot Tee');
  });
});

test.describe('r13-k1 Titel wächst beim Tippen – Board, iPad hoch (Touch)', { tag: ['@ipad', '@board'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });

  // r13-g6 (Anf. 4; Robin N083/V408): the board's overlay stands on the right since r13-g5 – the card it does not cover lies left of
  // its 320 px now (before: in the right half, beside the overlay on the left); a covered card is edited in the details (G5-E4)
  test('a tapped card beside the overlay (left of it) grows with 120 typed characters, no scroll field, the same height after Enter', async ({ page }) => {
    await gotoReady(page, '/');
    // a card the overlay does not cover: its title is edited in the card
    const c = (await cardsInView(page, { minX: 60, rightGap: 320 + 24 }))[0];
    expect(c, 'a card left of the overlay').toBeTruthy();
    await page.touchscreen.tap(rim(c).x, rim(c).y);
    // r14-et (Robin N310, L-78): the first tap writes (a second tap from r14-al1 until then, E40 (2))
    const f = cardField(page, c.id);
    await expect(f).toBeFocused();
    await page.waitForTimeout(600);
    const start = await boxOf(card(page, c.id));
    await page.keyboard.type(WORDS);
    await page.waitForTimeout(300);
    const m = await expectNoScroll(f);
    expect(m.value).toBe(cut(c.title + WORDS));
    const grown = await boxOf(card(page, c.id));
    expect(grown.height).toBeGreaterThan(start.height + 30);
    const fb = await boxOf(f);
    expect(fb.y + fb.height).toBeLessThanOrEqual(grown.y + grown.height + 0.5);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await page.waitForTimeout(700);
    // R13-SI1-B6 (H-98 point 7): the field wraps the title plain, the card at rest with the soft hyphens of a word that does not fit
    // a line alone – such a title may change by exactly one line (18 px) once, without a spring; every other title keeps its height
    // (here at 820: „Hausverwaltung“, „Stiegenhaus“ – 18 px measured)
    const shown = (await card(page, c.id).locator('[data-cardtitle]').textContent()) ?? '';
    const jump = Math.abs((await boxOf(card(page, c.id))).height - grown.height);
    if (shown.includes('­')) expect(Math.min(jump, Math.abs(jump - 18)), `an overlong word („${shown.replace(/­/g, '·')}“): the same height or one line`).toBeLessThanOrEqual(1);
    else expect(jump, 'the same height after Enter').toBeLessThanOrEqual(1);
  });
});

test.describe('r13-k1 Titel wächst beim Tippen – Handy-Seite der Details', { tag: ['@mobile', '@handy', '@details'] }, () => {
  test('item/[id]: the title field wraps and grows with 120 characters, at rest the whole title, the same height after Enter; 300 pasted become 120', async ({ page }) => {
    await gotoReady(page, `/item/${SEED_ITEM}`);
    const title = page.locator('[aria-label^="Titel ändern"]').first();
    await expect(title).toBeVisible();
    const oneLine = await boxOf(title.locator('xpath=..'));
    const before = (await title.getAttribute('aria-label'))!.replace(/^Titel ändern: /, '');
    await title.tap();
    const f = page.locator('textarea[aria-label="Titel"]');
    await expect(f).toBeFocused();
    await f.evaluate((el) => (el as HTMLTextAreaElement).setSelectionRange((el as HTMLTextAreaElement).value.length, (el as HTMLTextAreaElement).value.length));
    await page.keyboard.type(WORDS);
    await page.waitForTimeout(200);
    const m = await expectNoScroll(f, true);
    expect(m.value).toBe(cut(before + WORDS));
    const editing = await boxOf(f.locator('xpath=..'));
    expect(editing.height).toBeGreaterThan(oneLine.height + 40);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    const rest = await boxOf(title.locator('xpath=..'));
    expect(Math.abs(rest.height - editing.height), `edit ${editing.height} / rest ${rest.height}`).toBeLessThanOrEqual(1);
    await expect(title).toHaveText(m.value.trim());
    await title.tap();
    await expect(f).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(PASTE);
    const p = await expectNoScroll(f, true);
    expect(p.value).toBe(titleInput(PASTE));
  });
});

// ---------- pinboard ----------

test.describe('r13-k1 Titel wächst beim Tippen – Pinnwand-Karte, Maus 1440', { tag: ['@desktop', '@pinnwand'] }, () => {
  test('an item card writes 120 characters and 300 pasted ones: the field without scrolling, the card grows, the same height after Enter', async ({ page }) => {
    await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
    const item = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).first();
    await item.click({ position: { x: 60, y: 12 } });
    const f = page.locator(`${SCENE} [data-cardtitlefield]`);
    await expect(f).toBeFocused();
    await page.waitForTimeout(400);
    const start = await boxOf(item);
    const before = await f.inputValue();
    await page.keyboard.press('End');
    await page.keyboard.type(WORDS);
    await page.waitForTimeout(300);
    const m = await expectNoScroll(f);
    expect(m.value).toBe(cut(before + WORDS));
    const grown = await boxOf(item);
    expect(grown.height, 'the card grew').toBeGreaterThan(start.height + 30);
    const fb = await boxOf(f);
    expect(fb.y + fb.height).toBeLessThanOrEqual(grown.y + grown.height + 0.5);
    // R13-K1-B2: the card with the open title lies above every other card – each line is the field's, also where the card below
    // reaches (counter case: at least one line lies within another card's box)
    const hits = await linesOnTop(page, f);
    expect(hits.some((h) => h.under), `a line over a neighbouring card (seed board): ${JSON.stringify(hits)}`).toBe(true);
    for (const h of hits) expect(h.own, `line ${h.line} is the field's, not covered`).toBe(true);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await page.waitForTimeout(700);
    expect(Math.abs((await boxOf(item)).height - grown.height), 'the same height at rest').toBeLessThanOrEqual(1);
    // 300 pasted: 120, the breaks as spaces (before: removed – the words stuck together)
    await item.click({ position: { x: 60, y: 12 } });
    await expect(f).toBeFocused();
    await page.keyboard.type('x');
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(PASTE);
    await page.waitForTimeout(300);
    const p = await expectNoScroll(f);
    expect(p.value).toBe(titleInput(PASTE));
    await page.keyboard.press('Escape');
    // R13-K1-B1: a pasted list with blank lines – one space each, the whole list (maxLength counted the breaks), no scroll field;
    // saved as shown, the card keeps its height
    await item.click({ position: { x: 60, y: 12 } });
    await expect(f).toBeFocused();
    await page.keyboard.type('x');
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(LIST);
    await page.waitForTimeout(300);
    const l = await expectNoScroll(f);
    expect(l.value).toBe(LIST.replace(/\n+/g, ' '));
    const listed = await boxOf(item);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await page.waitForTimeout(700);
    expect(Math.abs((await boxOf(item)).height - listed.height), 'the same height at rest').toBeLessThanOrEqual(1);
    await expect(item).toContainText(l.value);
  });
});

// ---------- calendar ----------

/** Puts records into a store of the database (the app reads them on its next start). */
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

async function firstColumnId(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('columns', 'readonly').objectStore('columns').getAll();
          all.onsuccess = () => {
            const cols = (all.result as { id: string; order: number }[]).sort((a, b) => a.order - b.order);
            db.close();
            resolve(cols[0].id);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

const block = (page: Page, id: string) => page.locator(`${CUR} [data-itemid="${id}"]`);
const sheet = (page: Page) => page.locator(`${CUR} [data-blockedit]`);
const detailCard = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);

/** Two events of their own on Wednesday of KW 41 (one hour, half an hour) and an all-day one; then the hour grid. */
async function openCalendar(page: Page): Promise<void> {
  await gotoReady(page, '/calendar');
  const columnId = await firstColumnId(page);
  const at = Date.now();
  const base = { columnId, week: '2026-W41', createdAt: at, updatedAt: at, date: '2026-10-07' };
  await putRecords(page, 'items', [
    { ...base, id: 'k1-hour', title: 'Datenanalyse', start: '10:30', end: '11:30', sortKey: 'a0' },
    { ...base, id: 'k1-half', title: 'Kurz anrufen', start: '13:00', end: '13:30', sortKey: 'a1' },
    { ...base, id: 'k1-allday', title: 'Geburtstag', sortKey: 'a2' },
  ]);
  await page.reload();
  // r14-ka1 (requirement 5; L-78): in the head where it has room, on the phone in the menu „Ansicht“
  await kalenderModus(page, 'Stunden', { timeout: 60_000 });
  await expect(block(page, 'k1-hour')).toBeVisible();
  // the morning in view
  await page.evaluate((cur) => {
    const pages = document.querySelectorAll(cur);
    let n = pages[pages.length - 1] as HTMLElement | null;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    const b = document.querySelector(`${cur} [data-itemid="k1-hour"]`);
    if (n && b) n.scrollTop += b.getBoundingClientRect().top - n.getBoundingClientRect().top - 120;
  }, CUR);
  await page.waitForTimeout(400);
}

/** A double click on a block writes its title in the block (the details closed: in the card – then the card is used instead). */
async function writeInBlock(page: Page, id: string): Promise<Locator> {
  const b = await boxOf(block(page, id));
  await page.mouse.dblclick(b.x + 20, b.y + 8);
  return block(page, id).locator('textarea');
}

test.describe('r13-k1 Titel wächst beim Tippen – Kalender, Maus 1440', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('a block keeps its time height; its field grows as an overlay downward with 120 and 300 pasted characters; after the save the time geometry shows', async ({ page }) => {
    await openCalendar(page);
    for (const id of ['k1-hour', 'k1-half']) {
      const start = await boxOf(block(page, id));
      // the details open (the card would write instead): the double click writes in the block
      await page.keyboard.press('Escape');
      const b = await boxOf(block(page, id));
      await page.mouse.click(b.x + 20, b.y + 8);
      // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
      await page.keyboard.press('Escape');
      await page.keyboard.press('i');
      await expect(page.locator('[data-panel="details"]')).toBeVisible();
      await page.waitForTimeout(500);
      const f = await writeInBlock(page, id);
      await expect(f, `the title of ${id} writes in the block`).toBeFocused();
      const opened = await boxOf(block(page, id));
      await page.keyboard.press('End');
      await page.keyboard.type(WORDS);
      await page.waitForTimeout(250);
      const m = await expectNoScroll(f);
      expect(m.value).toHaveLength(TITLE_MAX_CHARS);
      expect((await boxOf(block(page, id))).height, 'the block keeps its time height').toBeCloseTo(opened.height, 0);
      const s = await boxOf(sheet(page));
      const fb = await boxOf(f);
      expect(s.y, 'the overlay starts at the block').toBeCloseTo(opened.y, 0);
      expect(s.y + s.height, 'the overlay reaches below the block').toBeGreaterThan(opened.y + opened.height + 10);
      expect(fb.y + fb.height, 'every line inside the overlay').toBeLessThanOrEqual(s.y + s.height + 0.5);
      // the overlay lies over what follows: its lower part is the field's
      const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-blockedit]'), { x: fb.x + 10, y: fb.y + fb.height - 6 });
      expect(hit, 'the overlay is on top').toBe(true);
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(PASTE);
      const p = await expectNoScroll(f);
      expect(p.value).toBe(titleInput(PASTE));
      await page.keyboard.press('Enter');
      await expect(f).toHaveCount(0);
      await expect(sheet(page)).toHaveCount(0);
      await page.waitForTimeout(400);
      const rest = await boxOf(block(page, id));
      expect(rest.height, 'the time geometry again').toBeCloseTo(start.height, 0);
      await expect(block(page, id)).toHaveAttribute('aria-label', new RegExp(`^${p.value.replace(/\s+/g, ' ').trim().slice(0, 20)}`));
    }
  });

  test('an all-day item: the overlay reaches below the all-day row over the day body; the row keeps its height', async ({ page }) => {
    await openCalendar(page);
    const b = await boxOf(block(page, 'k1-allday'));
    await page.mouse.click(b.x + 20, b.y + b.height / 2);
    // r13-kd3 (V429): the click opened the title in the block, as on the board – Esc ends it, then the key acts on the item
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(page.locator('[data-panel="details"]')).toBeVisible();
    await page.waitForTimeout(500);
    // R13-K1-B5: what lies, before the edit, left of the visible page in the all-day row (where the page before would show if the
    // row did not clip sideways) and in the day body below the row in Monday's column (beside the sheet)
    const b0 = await boxOf(block(page, 'k1-allday'));
    const pageLeft = (await boxOf(page.locator(CUR).first())).x;
    const probes = [
      { x: pageLeft - 8, y: b0.y + b0.height / 2 },
      { x: pageLeft + 12, y: b0.y + b0.height + 60 },
    ];
    await page.evaluate((pts) => {
      (window as unknown as { __k1At: (Element | null)[] }).__k1At = pts.map((p) => document.elementFromPoint(p.x, p.y));
    }, probes);
    const f = await writeInBlock(page, 'k1-allday');
    await expect(f).toBeFocused();
    const opened = await boxOf(block(page, 'k1-allday'));
    await page.keyboard.press('End');
    await page.keyboard.type(WORDS);
    await page.waitForTimeout(250);
    await expectNoScroll(f);
    expect((await boxOf(block(page, 'k1-allday'))).height).toBeCloseTo(opened.height, 0);
    const s = await boxOf(sheet(page));
    expect(s.y + s.height, 'below the all-day row').toBeGreaterThan(opened.y + opened.height + 30);
    const fb = await boxOf(f);
    const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-blockedit]'), { x: fb.x + 10, y: fb.y + fb.height - 6 });
    expect(hit, 'the overlay lies over the day body').toBe(true);
    // the row opened downward (one way on every platform): sideways it still clips the neighbouring pages, below the row every
    // press beside the sheet reaches what lay there before
    const same = await page.evaluate(
      (pts) => {
        const before = (window as unknown as { __k1At: (Element | null)[] }).__k1At;
        return pts.map((p, i) => {
          const el = document.elementFromPoint(p.x, p.y);
          return el !== null && el === before[i];
        });
      },
      probes,
    );
    expect(same[0], 'left of the page: no neighbouring page shows (sideways clip)').toBe(true);
    expect(same[1], 'below the row beside the sheet: the day body, as before').toBe(true);
    await page.keyboard.press('Enter');
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expect((await boxOf(block(page, 'k1-allday'))).height).toBeGreaterThan(0);
  });

  // r13-kd3 (V429, KD3-E3, requirement 5): the card has no title field any more – one click opens the title in the block, its sheet
  // grows with the lines and the card stands below it (before: a double click wrote the title in the card's own field)
  test('the calendar’s card: the block’s title grows with 120 and 300 pasted characters in its sheet, no scroll field; the card shows it whole after the save', async ({ page }) => {
    await openCalendar(page);
    const b = await boxOf(block(page, 'k1-hour'));
    await page.mouse.click(b.x + 20, b.y + 8);
    const f = block(page, 'k1-hour').locator('textarea');
    await expect(f).toBeFocused();
    await expect(detailCard(page).locator('textarea, input'), 'no title field in the card').toHaveCount(0);
    await page.keyboard.press('End');
    await page.keyboard.type(WORDS);
    await page.waitForTimeout(250);
    const m = await expectNoScroll(f);
    expect(m.value).toBe(cut(`Datenanalyse${WORDS}`));
    expect((await boxOf(f)).height, 'the field grew with its lines').toBeGreaterThan(60);
    // the card never covers the sheet while it grows: below it while it fits there whole, else beside it (R14-GF6-B3, Robin N214-7
    // „wieso man … überhaupt scrollen muss“ – before: it stayed below and scrolled inside, L-78)
    const sheetBox = await boxOf(block(page, 'k1-hour').locator('[data-blockedit]'));
    const cardBox = await boxOf(detailCard(page));
    const clear = cardBox.y >= sheetBox.y + sheetBox.height - 0.5 || cardBox.x >= sheetBox.x + sheetBox.width - 0.5 || cardBox.x + cardBox.width <= sheetBox.x + 0.5;
    expect(clear, `the card below or beside the sheet (card ${JSON.stringify(cardBox)}, sheet ${JSON.stringify(sheetBox)})`).toBe(true);
    const hidden = await detailCard(page).evaluate((el) => {
      const scroller = el.querySelector('[data-cardbody]')?.parentElement?.parentElement;
      return scroller ? scroller.scrollHeight - scroller.clientHeight : -1;
    });
    expect(hidden, 'the card shows all of its body, nothing to scroll').toBeLessThanOrEqual(1);
    await page.keyboard.press('Enter');
    await expect(f).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(detailCard(page).locator('[data-cardtitle]')).toHaveText(m.value.trim());
    await page.mouse.click(b.x + 20, b.y + 8);
    await expect(f).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(PASTE);
    const p = await expectNoScroll(f);
    expect(p.value).toBe(titleInput(PASTE));
    await page.keyboard.press('Escape');
  });
});
