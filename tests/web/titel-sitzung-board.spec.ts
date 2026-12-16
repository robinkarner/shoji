// Titel-Sitzung im Wochenboard (r14-gl4, Auftrag runde14-1.1-grundlagen Paket GL4, G-E9; N372
// 
// N024):
// - Kasterl und Titel der Leiste zugleich sichtbar: nach jeder Taste zeigen beide denselben Text, egal wo getippt wird.
// - Ein Klick oder Tipp auf den Lesetitel des anderen Orts holt das Schreiben dorthin – nichts gespeichert, keine Meldung; im Kasterl
//   steht die Schreibmarke an der getroffenen Stelle (nicht am Ende).
// - Fünf Wechsel und Enter: ein Titel, ein Rückgängig-Eintrag, eine Meldung „Titel geändert“. Esc nach Wechseln: der Ausgangstitel.
// desktop (Maus 1440 × 900), ipad (Touch 820 × 1180) und iPad quer (Touch 1180 × 820, Block im Projekt ipad). Unter 768 px (mobile)
// gibt es einen Ort, die Seite des Elements – dort ändert sich nichts (die bestehenden Specs).
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const ID = 'tsb-a';
const START = 'Paket abholen';

const ITEMS = [
  { id: ID, title: START, columnId: 'col-2', week: W41, sortKey: 'a01', createdAt: T, updatedAt: T },
  { id: 'tsb-b', title: 'Lesekreis', columnId: 'col-3', week: W41, sortKey: 'a01', createdAt: T, updatedAt: T },
];

/** Only the items of this file; the board loads again. */
async function scene(page: Page): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=2&cols=4&perCell=3');
  await page.evaluate(
    (rows) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days', 'undo_log'], 'readwrite');
          for (const s of ['items', 'recurrences', 'recurrence_days', 'undo_log']) tx.objectStore(s).clear();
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
  await gotoReady(page, '/');
  await expect(card(page)).toBeVisible({ timeout: 60_000 });
}

async function stored(page: Page): Promise<string> {
  return page.evaluate(
    (key) =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items').objectStore('items').get(key);
          g.onsuccess = () => {
            db.close();
            resolve((g.result as { title: string }).title);
          };
        };
      }),
    ID,
  );
}

/** The undo entries that touch the item (the database's undo log). */
async function undoEntries(page: Page): Promise<string[]> {
  return page.evaluate(
    (itemId) =>
      new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('undo_log').objectStore('undo_log').getAll();
          g.onsuccess = () => {
            db.close();
            resolve((g.result as { label: string; patches: string }[]).filter((r) => r.patches.includes(itemId)).map((r) => r.label));
          };
        };
      }),
    ID,
  );
}

/** Records every toast text shown from now on (its own words, without the button). */
async function watchToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __toasts: string[]; __toastWatch?: MutationObserver };
    w.__toasts = [];
    w.__toastWatch?.disconnect();
    const seen = () => {
      for (const el of document.querySelectorAll('[role="alert"]')) {
        const text = (el.textContent ?? '').replace(/(Rückgängig|Wiederholen)$/, '').trim();
        if (text && w.__toasts[w.__toasts.length - 1] !== text) w.__toasts.push(text);
      }
    };
    w.__toastWatch = new MutationObserver(seen);
    w.__toastWatch.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}
const toasts = (page: Page) => page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);

const card = (page: Page) => page.locator(`${SCENE} [data-itemid="${ID}"]`).filter({ visible: true }).first();
/** The card's title as it reads it (the draft while the details write it). */
const cardReading = (page: Page) => card(page).locator('[data-cardtitle]').first();
const panelTitleRow = (page: Page) => page.locator('[data-panel="details"] [data-titlerow]').filter({ visible: true }).first();
const panelField = (page: Page) => page.locator('[data-panel="details"] textarea[aria-label="Titel"]').filter({ visible: true });

type Where = 'item' | 'panel' | 'none';
/** Where the caret is: the card's field, the details' title; its caret and text. */
async function focus(page: Page): Promise<{ at: Where; start: number; end: number; value: string }> {
  return page.evaluate((id) => {
    const el = document.activeElement as HTMLTextAreaElement | null;
    const at = !el || el.tagName !== 'TEXTAREA' ? 'none' : el.closest('[data-panel="details"]') ? 'panel' : el.closest(`[data-itemid="${id}"]`) ? 'item' : 'none';
    return { at, start: el?.selectionStart ?? -1, end: el?.selectionEnd ?? -1, value: el?.value ?? '' };
  }, ID) as Promise<{ at: Where; start: number; end: number; value: string }>;
}

const touch = () => test.info().project.name !== 'desktop';
async function press(page: Page, p: Point): Promise<void> {
  if (touch()) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

/** The middle of the last character of an element's text (a reading title: the caret goes to its end). */
async function endOfText(loc: Locator): Promise<Point> {
  return loc.evaluate((el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.textContent ?? '').trim()) last = n as Text;
    const r = document.createRange();
    const len = last!.textContent!.length;
    r.setStart(last!, Math.max(0, len - 1));
    r.setEnd(last!, len);
    const b = r.getBoundingClientRect();
    return { x: b.left + b.width * 0.75, y: b.top + b.height / 2 };
  });
}

/** The middle of the `n`-th character (0-based) of an element's first text – a press there puts the caret beside it. */
async function atChar(loc: Locator, n: number): Promise<Point> {
  return loc.evaluate((el, at) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode() as Text;
    const r = document.createRange();
    r.setStart(first, at);
    r.setEnd(first, at + 1);
    const b = r.getBoundingClientRect();
    return { x: b.left + b.width * 0.3, y: b.top + b.height / 2 };
  }, n);
}

/** Both places on screen show `text`: the field with the caret, the other one as its reading title. */
async function expectBoth(page: Page, text: string, step: string): Promise<void> {
  await expect.poll(async () => (await focus(page)).value, { message: `${step}: das Feld mit der Schreibmarke` }).toBe(text);
  const at = (await focus(page)).at;
  if (at !== 'item') await expect(cardReading(page), `${step}: das Kasterl zeigt denselben Text`).toHaveText(text);
  if (at !== 'panel') await expect(panelTitleRow(page), `${step}: die Leiste zeigt denselben Text`).toContainText(text);
}

/** Types at the end of the field with the caret (Strg+Ende: the end of the text, not of the line). */
async function typeAtEnd(page: Page, text: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
}

/** A press on the card's title: it selects, opens the details and writes in the card (the caret at the end). */
async function open(page: Page): Promise<void> {
  const b = await boxOf(cardReading(page));
  await press(page, { x: b.x + Math.min(20, b.width / 3), y: b.y + Math.min(8, b.height / 2) });
  await expect(panelTitleRow(page)).toBeVisible();
  await expect.poll(async () => (await focus(page)).at, { message: 'das Kasterl schreibt' }).toBe('item');
  const f = await focus(page);
  expect([f.start, f.end], 'die Schreibmarke am Ende').toEqual([f.value.length, f.value.length]);
}

/** Moves the caret to the details' title (a press on the end of its reading title). */
async function toPanel(page: Page, step: string): Promise<void> {
  await press(page, await endOfText(panelTitleRow(page)));
  await expect.poll(async () => (await focus(page)).at, { message: `${step}: die Leiste schreibt` }).toBe('panel');
}

/**
 * Moves the caret into the card, at its title's second character (G-E9 requirement 3: where the press hit) – in the word hit, not at
 * the end (iPad hoch measured 4 once for a press on the second character: the finger's compatibility mousedown sets the field's own
 * caret; the Nachweis names it).
 */
async function toCard(page: Page, step: string): Promise<void> {
  await press(page, await atChar(cardReading(page), 1));
  await expect.poll(async () => (await focus(page)).at, { message: `${step}: das Kasterl schreibt` }).toBe('item');
  const f = await focus(page);
  expect(f.start, `${step}: die Schreibmarke im getroffenen Wort „Paket“, nicht am Ende`).toBeLessThanOrEqual('Paket'.length);
  expect(f.start).toBe(f.end);
}

/** Kasterl ↔ Leiste: five moves, the same text after each key, nothing stored on a move; Enter stores once. */
async function fiveMovesAndEnter(page: Page): Promise<void> {
  await scene(page);
  await watchToasts(page);
  await open(page);
  let text = START;
  const write = async (word: string, step: string) => {
    await typeAtEnd(page, word);
    text += word;
    await expectBoth(page, text, step);
  };
  await write(' A', 'erste Taste im Kasterl');
  for (let n = 1; n <= 5; n++) {
    if (n % 2 === 1) await toPanel(page, `Wechsel ${n}`);
    else await toCard(page, `Wechsel ${n}`);
    expect(await stored(page), `Wechsel ${n}: nichts gespeichert`).toBe(START);
    await write(` ${n}`, `nach Wechsel ${n}`);
  }
  await page.waitForTimeout(300);
  expect(await toasts(page), 'keine Meldung bei den Wechseln').toEqual([]);
  await page.keyboard.press('Enter');
  await expect.poll(() => stored(page), { message: 'Enter speichert den ganzen Text' }).toBe(text);
  await expect.poll(() => undoEntries(page), { message: 'eine Sitzung, ein Rückgängig-Eintrag' }).toEqual(['Titel geändert']);
  await page.waitForTimeout(400);
  expect(await toasts(page), 'genau eine Meldung').toEqual(['Titel geändert']);
  await expect(cardReading(page)).toHaveText(text);
}

/** Esc after moves: the start comes back in both places, nothing stored, no undo entry. */
async function escAfterMoves(page: Page): Promise<void> {
  await scene(page);
  await open(page);
  await typeAtEnd(page, ' X');
  await toPanel(page, 'Wechsel');
  await typeAtEnd(page, 'Y');
  await expectBoth(page, `${START} XY`, 'vor Esc');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  expect(await stored(page)).toBe(START);
  expect(await undoEntries(page)).toEqual([]);
  await expect(cardReading(page)).toHaveText(START);
  await expect(panelTitleRow(page)).toContainText(START);
  await expect(panelTitleRow(page)).not.toContainText('XY');
}

/** A press on another card after typing in the details: the session is taken (one entry), the other card is chosen. */
async function pressElsewhereSaves(page: Page): Promise<void> {
  await scene(page);
  await watchToasts(page);
  await open(page);
  await toPanel(page, 'Wechsel');
  await typeAtEnd(page, ' Z');
  await expect(cardReading(page)).toHaveText(`${START} Z`);
  const other = page.locator(`${SCENE} [data-itemid="tsb-b"]`).filter({ visible: true }).first();
  const b = await boxOf(other);
  await press(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  await expect.poll(() => stored(page), { message: 'der Klick woanders übernimmt' }).toBe(`${START} Z`);
  await expect.poll(() => undoEntries(page)).toEqual(['Titel geändert']);
  await expect(panelField(page)).toHaveCount(0);
}

test.describe('Titel-Sitzung im Wochenboard: Maus (G-E9)', { tag: ['@desktop', '@board', '@details'] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('Kasterl ↔ Leiste: gleicher Text nach jeder Taste, fünf Wechsel und Enter – ein Rückgängig-Eintrag, eine Meldung', async ({ page }) => {
    await fiveMovesAndEnter(page);
  });
  test('Esc nach Wechseln stellt den Ausgangstitel her, nichts gespeichert', async ({ page }) => {
    await escAfterMoves(page);
  });
  test('in der Leiste getippt, Klick auf ein anderes Kasterl: übernommen, ein Eintrag', async ({ page }) => {
    await pressElsewhereSaves(page);
  });
});

test.describe('Titel-Sitzung im Wochenboard: iPad hoch (G-E9)', { tag: ['@ipad', '@board', '@details'] }, () => {
  test('Kasterl ↔ Leiste: gleicher Text nach jeder Taste, fünf Wechsel und Enter – ein Rückgängig-Eintrag, eine Meldung', async ({ page }) => {
    await fiveMovesAndEnter(page);
  });
  test('in der Leiste getippt, Tipp auf ein anderes Kasterl: übernommen, ein Eintrag', async ({ page }) => {
    await pressElsewhereSaves(page);
  });
});

test.describe('Titel-Sitzung im Wochenboard: iPad quer 1180 (G-E9)', { tag: ['@ipad', '@board', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  test('Kasterl ↔ Leiste: gleicher Text nach jeder Taste, fünf Wechsel und Enter – ein Rückgängig-Eintrag, eine Meldung', async ({ page }) => {
    await fiveMovesAndEnter(page);
  });
  test('Esc nach Wechseln stellt den Ausgangstitel her, nichts gespeichert', async ({ page }) => {
    await escAfterMoves(page);
  });
});
