// Titel-Sitzung im Kalender (r14-gl4, Auftrag runde14-1.1-grundlagen Paket GL4, Anlauf; G-E9; N372
// 
// N024):
// - Block und Detailkarte zugleich sichtbar: nach jeder Taste zeigen beide denselben Text; ein Klick oder Tipp auf den Lesetitel des
//   anderen Orts holt das Schreiben dorthin – nichts gespeichert, keine Meldung; die Karte behält ihre Höhe.
// - „Details“ an der Karte (GPV3) ist ein Ortswechsel: die Sitzung geht in den Titel der Leiste, die Schreibmarke am Ende, keine
//   Meldung; der Block zeigt weiter denselben Text (die Karte schließt mit der offenen Leiste, wie bisher, useDetailCardId).
// - Fünf Wechsel und Enter: ein Titel, ein Rückgängig-Eintrag, eine Meldung „Titel geändert“. Esc nach Wechseln: der Ausgangstitel.
// desktop (Maus 1440 × 900), ipad (Touch 820 × 1180) und iPad quer (Touch 1180 × 820, Block im Projekt ipad). Wo der Tag kein
// lesbares Feld hergibt (R14-GF6-G1), schreibt der Titel zuerst im Kopf der Karte; ein Tipp auf den Block schreibt dann dort weiter.
// Das Element steht am Dienstag: ein Block, über dem die Leiste als Overlay liegt (auch halb), schreibt nach der Regel der Startorte
// in der Leiste (titleEditPlace, G5-E4) – ein Tipp darauf ist dort kein Ortswechsel; die Leiste behält Schreibmarke und Tasten
// (R14-GL4-B1, Prüfung des Anlaufs). Das Wochenboard: titel-sitzung-board.spec.ts.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, type Point, test } from './fixtures';

const SEED = '/calendar?seed=42&weeks=2&cols=4&perCell=3';
const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const ID = 'ts-sec';
const START = 'Paket abholen';

const ITEMS = [
  { id: ID, title: START, columnId: 'col-3', week: W41, sortKey: 'a01', createdAt: T, updatedAt: T, date: '2026-10-06', timeRangeId: 'tr-nachmittag' },
  { id: 'ts-other', title: 'Lesekreis', columnId: 'col-2', week: W41, sortKey: 'a02', createdAt: T, updatedAt: T, date: '2026-10-07', timeRangeId: 'tr-vormittag' },
];

/** Only the items of this file; the calendar loads again. */
async function scene(page: Page): Promise<void> {
  await gotoReady(page, SEED);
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
  await gotoReady(page, '/calendar');
  await expect(item$(page)).toBeVisible({ timeout: 60_000 });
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

const item$ = (page: Page) => page.locator(`${SCENE} [data-itemid="${ID}"]`).filter({ visible: true }).first();
const card = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);
const cardReading = (page: Page) => card(page).locator('[data-cardtitle="full"]');
const panelField = (page: Page) => page.locator('[data-panel="details"] textarea[aria-label="Titel"]').filter({ visible: true });

type Where = 'item' | 'card' | 'panel' | 'none';
/** Where the caret is: the item's field, the card's head, the details' title; its caret and text. */
async function focus(page: Page): Promise<{ at: Where; start: number; end: number; value: string }> {
  return page.evaluate((id) => {
    const el = document.activeElement as HTMLTextAreaElement | null;
    const at = !el || el.tagName !== 'TEXTAREA' ? 'none' : el.closest('[data-detailcard]') ? 'card' : el.closest('[data-panel="details"]') ? 'panel' : el.closest(`[data-itemid="${id}"]`) ? 'item' : 'none';
    return { at, start: el?.selectionStart ?? -1, end: el?.selectionEnd ?? -1, value: el?.value ?? '' };
  }, ID) as Promise<{ at: Where; start: number; end: number; value: string }>;
}

const touch = () => test.info().project.name !== 'desktop';
async function press(page: Page, p: Point): Promise<void> {
  if (touch()) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

/** The middle of the last character of an element's text (the reading title: the caret goes to its end). */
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

/**
 * A point on the item's title text where it is drawn (its first word): the end of a long title may lie clipped beyond the item,
 * narrower beside the open details.
 */
async function onItemText(page: Page): Promise<Point> {
  const b = await boxOf(item$(page));
  return { x: b.x + Math.min(24, b.width / 3), y: b.y + Math.min(10, b.height / 2) };
}

/** Every place on screen shows `text`: the field with the caret, the block, the card (open: its reading title or field). */
async function expectEverywhere(page: Page, text: string, step: string): Promise<void> {
  await expect.poll(async () => (await focus(page)).value, { message: `${step}: das Feld mit der Schreibmarke` }).toBe(text);
  const at = (await focus(page)).at;
  if (at !== 'item') await expect(item$(page), `${step}: der Block zeigt denselben Text`).toContainText(text);
  if (at !== 'card' && (await card(page).count()) > 0) await expect(cardReading(page), `${step}: die Karte zeigt denselben Text`).toHaveText(text);
}

/** Opens the item's title by a press: the caret at the end, in the block or (R14-GF6-G1) in the card's head. */
async function open(page: Page): Promise<Where> {
  const b = await boxOf(item$(page));
  await press(page, { x: b.x + Math.min(24, b.width / 3), y: b.y + Math.min(10, b.height / 2) });
  await expect(card(page)).toHaveAttribute('data-detailcard', ID);
  await expect.poll(async () => (await focus(page)).at, { message: 'der Titel schreibt' }).not.toBe('none');
  await expect.poll(() => card(page).evaluate((el) => el.getAnimations().length)).toBe(0);
  const f = await focus(page);
  expect([f.start, f.end], 'die Schreibmarke am Ende').toEqual([f.value.length, f.value.length]);
  return f.at;
}

/** Presses the other place of the card (its reading title, or the block when the card's head writes); returns where it writes. */
async function moveOnCard(page: Page, from: Where): Promise<Where> {
  if (from === 'item') await press(page, await endOfText(cardReading(page)));
  else await press(page, await onItemText(page));
  await page.waitForTimeout(300);
  return (await focus(page)).at;
}

/** „Details“ in the card: the session goes into the details' title, the caret at its end (GPV3). */
async function toDetails(page: Page): Promise<void> {
  const b = await boxOf(card(page).getByRole('button', { name: 'Details', exact: true }));
  await press(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  await expect(panelField(page), 'der Titel der Leiste schreibt').toBeFocused();
  const f = await focus(page);
  expect(f.at).toBe('panel');
  expect([f.start, f.end], 'die Schreibmarke in der Leiste am Ende').toEqual([f.value.length, f.value.length]);
}

/** Types at the end of the field with the caret (Strg+Ende: the end of the text, not of the line the caret is on). */
async function typeAtEnd(page: Page, text: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(text);
}

/**
 * The flow of the Abnahme: block (or card head) ↔ card ↔ details – five moves, the same text after each key, the card's height kept
 * while it stays; Enter stores once: one undo entry, one toast.
 */
async function fiveMovesAndEnter(page: Page): Promise<void> {
  await scene(page);
  await watchToasts(page);
  let at = await open(page);
  const height = (await boxOf(card(page))).height;
  let text = START;
  const write = async (word: string, step: string) => {
    await typeAtEnd(page, word);
    text += word;
    await expectEverywhere(page, text, step);
  };
  await write(' A', 'erste Taste');
  // the block writes itself only where its day holds a readable field (R14-GF6-G1, titleWritePlace); else the card's head does, and
  // with the details open (the card closed) their title – a tap on such a block is no move
  let blockWrites = at === 'item';
  let moves = 0;
  // move 1 and 2: the other place of the card and back
  for (const n of [1, 2]) {
    const before = at;
    at = await moveOnCard(page, before);
    if (before === 'item') expect(at, `Wechsel ${n}: der Klick auf den Lesetitel schreibt in der Karte`).toBe('card');
    else expect(['item', 'card'], `Wechsel ${n}: schreibt im Block oder (kein lesbares Feld im Tag) weiter in der Karte`).toContain(at);
    if (at !== before) moves += 1;
    blockWrites ||= at === 'item';
    expect(Math.abs((await boxOf(card(page))).height - height), `Wechsel ${n}: die Karte behält ihre Höhe`).toBeLessThanOrEqual(1);
    expect(await stored(page), `Wechsel ${n}: nichts gespeichert`).toBe(START);
    await write(` ${n}`, `nach Wechsel ${n}`);
  }
  // move 3: „Details“ (GPV3)
  await toDetails(page);
  moves += 1;
  expect(await stored(page), 'Wechsel 3 („Details“): nichts gespeichert').toBe(START);
  await write(' D', 'in der Leiste');
  // move 4: back to the block (its day holds no field: the details' title writes on – titleWritePlace 'panel', the card closed)
  await press(page, await onItemText(page));
  await page.waitForTimeout(400);
  if (blockWrites) {
    await expect.poll(async () => (await focus(page)).at, { message: 'Wechsel 4: zurück am Block' }).toBe('item');
    moves += 1;
  } else await expect.poll(async () => (await focus(page)).at, { message: 'kein lesbares Feld im Tag: die Leiste schreibt weiter' }).toBe('panel');
  expect(await stored(page), 'Wechsel 4: nichts gespeichert').toBe(START);
  await write(' E', 'nach Wechsel 4');
  // move 5: the details' title by a press on it
  if ((await focus(page)).at !== 'panel') {
    await press(page, await endOfText(page.locator('[data-panel="details"] [data-titlerow]').filter({ visible: true }).first()));
    await expect.poll(async () => (await focus(page)).at, { message: 'Wechsel 5: in der Leiste' }).toBe('panel');
    moves += 1;
    expect(await stored(page), 'Wechsel 5: nichts gespeichert').toBe(START);
  }
  expect(await toasts(page), 'keine Meldung bei den Wechseln').toEqual([]);
  expect(moves, blockWrites ? 'fünf Wechsel' : 'ohne Feld im Tag: nur Karte → Leiste').toBe(blockWrites ? 5 : 1);
  await write(' F', 'nach Wechsel 5');
  await page.keyboard.press('Enter');
  await expect.poll(() => stored(page), { message: 'Enter speichert den ganzen Text' }).toBe(text);
  await expect.poll(() => undoEntries(page), { message: 'eine Sitzung, ein Rückgängig-Eintrag' }).toEqual(['Titel geändert']);
  await page.waitForTimeout(400);
  expect(await toasts(page), 'genau eine Meldung').toEqual(['Titel geändert']);
}

/** Esc after moves: the start comes back everywhere, nothing stored, no undo entry. */
async function escAfterMoves(page: Page): Promise<void> {
  await scene(page);
  let at = await open(page);
  await typeAtEnd(page, ' X');
  at = await moveOnCard(page, at);
  await typeAtEnd(page, 'Y');
  await expectEverywhere(page, `${START} XY`, 'vor Esc');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  expect(await stored(page)).toBe(START);
  expect(await undoEntries(page)).toEqual([]);
  await expect(item$(page)).toContainText(START);
  await expect(item$(page)).not.toContainText('XY');
  if ((await card(page).count()) > 0) await expect(cardReading(page)).toHaveText(START);
  expect(['item', 'card']).toContain(at);
}

/** GPV3: in the block (or card head) typed, „Details“, typed on in the details, Enter – one title, one toast, one undo entry. */
async function detailsMove(page: Page): Promise<void> {
  await scene(page);
  await watchToasts(page);
  await open(page);
  await typeAtEnd(page, ' A');
  await toDetails(page);
  await expect(item$(page), 'der Block zeigt weiter denselben Text').toContainText(`${START} A`);
  await page.waitForTimeout(400);
  expect(await toasts(page), 'beim Wechsel keine Meldung').toEqual([]);
  await typeAtEnd(page, ' B');
  await expect(item$(page)).toContainText(`${START} A B`);
  await page.keyboard.press('Enter');
  await expect.poll(() => stored(page)).toBe(`${START} A B`);
  await expect.poll(() => undoEntries(page)).toEqual(['Titel geändert']);
  await page.waitForTimeout(400);
  expect(await toasts(page)).toEqual(['Titel geändert']);
}

/**
 * R14-GL4-B1 (Prüfung des Anlaufs): typed in the details' title after „Details“, then a tap on the block. Where the block's day holds
 * no readable field (the details' title writes there by the rule of the start places) the details' title keeps the caret and every
 * key; where it holds one, the block writes on. Either way the keys arrive, nothing is stored, and a press elsewhere (another
 * item) takes the session – one entry. Before the fix the session hung at the block without a field: keys went nowhere.
 */
async function blockTapAfterDetails(page: Page): Promise<void> {
  await scene(page);
  await open(page);
  await typeAtEnd(page, ' A');
  await toDetails(page);
  await typeAtEnd(page, ' B');
  await press(page, await onItemText(page));
  await page.waitForTimeout(400);
  const at = (await focus(page)).at;
  expect(['panel', 'item'], 'R14-GL4-B1: die Schreibmarke steht in einem Feld (Leiste oder Block), nie nirgends').toContain(at);
  expect(await stored(page), 'der Tipp speichert nichts').toBe(START);
  await typeAtEnd(page, ' C');
  await expectEverywhere(page, `${START} A B C`, 'die Taste nach dem Tipp kommt an');
  // a press elsewhere (another item): the session is taken, once
  const other = page.locator(`${SCENE} [data-itemid="ts-other"]`).filter({ visible: true }).first();
  const b = await boxOf(other);
  await press(page, { x: b.x + Math.min(24, b.width / 3), y: b.y + Math.min(10, b.height / 2) });
  await expect.poll(() => stored(page), { message: 'der Tipp woanders übernimmt' }).toBe(`${START} A B C`);
  await expect.poll(() => undoEntries(page)).toEqual(['Titel geändert']);
}

test.describe('Titel-Sitzung im Kalender: Maus (G-E9)', { tag: ['@desktop', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('Block ↔ Karte ↔ Leiste: gleicher Text nach jeder Taste, fünf Wechsel und Enter – ein Rückgängig-Eintrag, eine Meldung', async ({ page }) => {
    await fiveMovesAndEnter(page);
  });
  test('Esc nach Wechseln stellt den Ausgangstitel her, nichts gespeichert', async ({ page }) => {
    await escAfterMoves(page);
  });
  test('GPV3: im Block tippen, „Details“, in der Leiste weiter, Enter – ein Titel, eine Meldung, ein Rückgängig', async ({ page }) => {
    await detailsMove(page);
  });
});

test.describe('Titel-Sitzung im Kalender: iPad hoch (G-E9)', { tag: ['@ipad', '@kalender', '@details'] }, () => {
  test('Block ↔ Karte ↔ Leiste: gleicher Text nach jeder Taste, fünf Wechsel und Enter – ein Rückgängig-Eintrag, eine Meldung', async ({ page }) => {
    await fiveMovesAndEnter(page);
  });
  test('GPV3: tippen, „Details“, in der Leiste weiter, Enter – ein Titel, eine Meldung, ein Rückgängig', async ({ page }) => {
    await detailsMove(page);
  });
  test('R14-GL4-B1: nach „Details“ in der Leiste getippt, Tipp auf den Block – die Tasten kommen an, Tipp woanders übernimmt', async ({ page }) => {
    await blockTapAfterDetails(page);
  });
});

test.describe('Titel-Sitzung im Kalender: iPad quer 1180 (G-E9)', { tag: ['@ipad', '@kalender', '@details'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  test('Block ↔ Karte ↔ Leiste: gleicher Text nach jeder Taste, fünf Wechsel und Enter – ein Rückgängig-Eintrag, eine Meldung', async ({ page }) => {
    await fiveMovesAndEnter(page);
  });
  test('Esc nach Wechseln stellt den Ausgangstitel her, nichts gespeichert', async ({ page }) => {
    await escAfterMoves(page);
  });
  test('R14-GL4-B1: nach „Details“ in der Leiste getippt, Tipp auf den Block – die Tasten kommen an, Tipp woanders übernimmt', async ({ page }) => {
    await blockTapAfterDetails(page);
  });
});
