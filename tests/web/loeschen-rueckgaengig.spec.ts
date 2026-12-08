// Löschen mit Rückgängig statt Rückfrage (r14-ru; Auftrag runde14-1.0.2-teil-c, Paket RU, E30; Robin N237 „Alles so, wie du es
// standardmäßig gemacht hättest mit Empfehlung.“ to VARIANTEN-2 question 3 – V293 „löschen von element über seitenleiste bitte
// bestätigen lassen“ overruled for a single element; V331 „auch bei entfernen drücken nach ausgwählen element nach bestätigung
// fragen“ stays):
// - the bin of a single element of no series deletes at once – in the details (board), in the detail card (calendar), on the
//   element's page (phone) –: no question, the details or the card close, the toast „Element gelöscht“ with „Rückgängig“ brings it
//   back (readable, 44 px at the touch);
// - an element of a series still asks with its three ways („Nur diese Woche · Ab hier beenden · Ganze Routine“), nothing goes
//   before the answer;
// - two chosen elements ask „2 Elemente löschen?“ (the multiple choice's bar), Entf asks „„X“ löschen?“ as before.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts). Items replaced in the database (columns and ranges of the seed stay).

import type { Locator, Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/?seed=42&weeks=2&cols=4&perCell=3';
const ROUTINES = '/?seed=42&weeks=6&cols=2&perCell=3&routines=3';
const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const W42 = '2026-W42';
const TODAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [
  item('ru-board', 'col-1', 'Angebot schreiben', { date: TODAY }),
  item('ru-next', 'col-1', 'Unterlagen sortieren', { date: TODAY }),
  item('ru-block', 'col-2', 'Zahnarzt', { date: TODAY, start: '10:30', end: '11:30' }),
  item('ru-a', 'col-3', 'Rechnung prüfen', { date: TODAY }),
  item('ru-b', 'col-3', 'Paket abholen', { date: TODAY }),
  item('ru-key', 'col-4', 'Brief schreiben', { date: TODAY }),
];

const touch = () => test.info().project.name !== 'desktop';
const phone = () => test.info().project.name === 'mobile';
const question = (page: Page): Locator => page.getByRole('alertdialog');
const toast = (page: Page): Locator => page.getByRole('alert');
const bin = (scope: Locator): Locator => scope.getByRole('button', { name: 'Element löschen', exact: true });
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"], [data-panel="details"]`).filter({ visible: true }).first();
const card = (page: Page): Locator => page.locator(`${SCENE} [data-detailcard]`).first();
const item$ = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"]:not([data-calpage="near"] *)`).first();

/** A press as the project's pointer does it. */
async function press(page: Page, loc: Locator): Promise<void> {
  if (touch()) await loc.tap();
  else await loc.click();
}

/** The items replaced in the database (no series), then `path` loads. */
async function scene(page: Page, path: string): Promise<void> {
  await gotoReady(page, SEED);
  await page.evaluate(
    (items) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          for (const r of items) tx.objectStore('items').put(r);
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

/** The stored item ({} when it is gone). */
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

/** The bin deleted `id` without a question: gone from the store, no dialog, the toast with „Rückgängig“ (readable at the touch). */
async function expectGoneWithoutQuestion(page: Page, id: string): Promise<Locator> {
  await expect.poll(async () => (await stored(page, id)).id, { message: 'gone from the store' }).toBeUndefined();
  await expect(question(page), 'no question (E30)').toHaveCount(0);
  await expect(toast(page)).toContainText('Element gelöscht');
  const undo = toast(page).getByRole('button', { name: 'Rückgängig' });
  await expect(undo).toBeVisible();
  if (touch()) {
    await expectLesbar(toast(page).getByText(/^Element gelöscht/).first(), { name: 'die Meldung „Element gelöscht“' });
    await expectTouchZiel(undo, 44, { name: '„Rückgängig“' });
  }
  return undo;
}

/** „Rückgängig“ in the toast brings `id` back. */
async function undoBrings(page: Page, undo: Locator, id: string): Promise<void> {
  await press(page, undo);
  await expect.poll(async () => (await stored(page, id)).id, { message: 'back in the store' }).toBe(id);
}

test.describe('Löschen: der Mülleimer löscht ein einzelnes Element ohne Rückfrage (E30)', { tag: ['@desktop', '@ipad', '@mobile', '@details', '@board'] }, () => {
  test('in den Details (Board) bzw. auf der Seite des Elements (Handy): kein Dialog, die Details schließen, „Rückgängig“ holt es zurück', async ({ page }) => {
    // the phone: the element's page (the details as a route); else the board's details over the address
    await scene(page, phone() ? '/item/ru-board' : '/?item=ru-board');
    const d = details(page);
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's or the panel's opening window (D12)
    await expect(bin(d)).toBeVisible();
    if (touch()) await expectTouchZiel(bin(d), 44, { name: 'der Mülleimer' });
    // a bin that deletes at once opens no dialog: no „aria-haspopup“ for it
    expect(await bin(d).getAttribute('aria-haspopup')).toBeNull();
    await press(page, bin(d));
    const undo = await expectGoneWithoutQuestion(page, 'ru-board');
    if (phone()) await expect.poll(() => new URL(page.url()).pathname, { message: 'the page closes' }).not.toMatch(/^\/item\//);
    else await expect(page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true }), 'the details close').toHaveCount(0);
    // with the mouse the focus goes to the neighbour's card (as Entf and the question did)
    if (!touch()) {
      await expect
        .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? ''), { message: 'the focus on a neighbour card' })
        .not.toBe('');
      expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest('[data-itemid]')?.getAttribute('data-itemid'))).not.toBe('ru-board');
    }
    await undoBrings(page, undo, 'ru-board');
    if (!phone()) await expect(item$(page, 'ru-board')).toBeVisible();
  });

  test('in der Detailkarte (Kalender): kein Dialog, die Karte schließt, „Rückgängig“ holt den Block zurück', async ({ page }) => {
    test.skip(phone(), 'am Handy öffnet ein Element die Details-Seite, nicht die Karte (Fall oben)');
    await scene(page, '/calendar');
    await expect(page.locator(`${SCENE} [data-calpage="current"] [data-itemid]`).first()).toBeVisible({ timeout: 60_000 });
    await kalenderModus(page, 'Stunden');
    await page.waitForTimeout(300);
    const b = await boxOf(item$(page, 'ru-block'));
    const at = { x: b.x + Math.min(16, b.width / 4), y: b.y + Math.min(8, b.height / 2) };
    if (touch()) await page.touchscreen.tap(at.x, at.y);
    else await page.mouse.click(at.x, at.y);
    await expect(card(page)).toBeVisible();
    await page.waitForTimeout(300);
    if (touch()) await expectTouchZiel(bin(card(page)), 44, { name: 'der Mülleimer der Karte' });
    await press(page, bin(card(page)));
    const undo = await expectGoneWithoutQuestion(page, 'ru-block');
    await expect(item$(page, 'ru-block')).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-detailcard]`), 'the card closes').toHaveCount(0);
    await undoBrings(page, undo, 'ru-block');
    await expect(item$(page, 'ru-block')).toBeVisible();
  });
});

test.describe('Löschen: was weiter fragt (E30, V331)', { tag: ['@desktop', '@ipad', '@mobile', '@details', '@board'] }, () => {
  test('ein Element einer Serie: der Mülleimer fragt mit drei Wegen, vor der Antwort geht nichts; „Abbrechen“ lässt es', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    const id = `rt-1~${W42}`;
    await expect.poll(async () => (await stored(page, id)).id, { message: 'the routine’s week item', timeout: 30_000 }).toBe(id);
    await gotoReady(page, phone() ? `/item/${id}` : `/?item=${id}`);
    const d = details(page);
    await expect(d).toBeVisible();
    await page.waitForTimeout(400);
    await press(page, bin(d));
    const q = page.locator('[data-confirm="item"]');
    await expect(q).toBeVisible();
    await expect(q.getByRole('radio')).toHaveText([/^Nur diese Woche/, /^Ab hier beenden/, /^Ganze Routine/]);
    expect((await stored(page, id)).id, 'nothing goes before the answer').toBe(id);
    if (touch()) for (const name of ['Abbrechen', 'Löschen']) await expectTouchZiel(q.getByRole('button', { name }), 44, { name });
    await page.waitForTimeout(400); // the scrim's arming window: the opening tap's ghost click must not close it
    await press(page, q.getByRole('button', { name: 'Abbrechen' }));
    await expect(q).toHaveCount(0);
    expect((await stored(page, id)).id, 'still there').toBe(id);
  });

  test('zwei gewählte Elemente: „2 Elemente löschen?“; Entf an einem Element fragt „„X“ löschen?“ wie bisher', async ({ page }) => {
    test.skip(touch(), 'Strg-Klick und Entf mit der Maus (am Touch: r13-u12 „Auswählen“, Handtest H-32)');
    await scene(page, '/');
    const [a, b] = [item$(page, 'ru-a'), item$(page, 'ru-b')];
    await expect(a).toBeVisible();
    for (const c of [a, b]) {
      const r = await boxOf(c);
      await page.keyboard.down('Control');
      await page.mouse.click(r.x + 10, r.y + r.height - 4);
      await page.keyboard.up('Control');
    }
    await expect(page.locator(`${SCENE} [data-selectionbar]`)).toContainText('2 ausgewählt');
    await page.locator(`${SCENE} [data-selectionaction="delete"]`).click();
    const many = page.locator('[data-confirm="item"][data-confirmmany="2"]');
    await expect(many).toContainText('2 Elemente löschen?');
    await many.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(many).toHaveCount(0);
    expect((await stored(page, 'ru-a')).id).toBe('ru-a');
    await page.keyboard.press('Escape');
    // Entf on one chosen element (V331): the question at the element
    const k = await boxOf(item$(page, 'ru-key'));
    await page.mouse.click(k.x + 10, k.y + k.height - 4);
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? ''), { message: 'the element chosen' }).toBe('ru-key');
    await page.waitForTimeout(450); // the board glides beside the opening panel (r13-u4)
    await page.keyboard.press('Delete');
    await expect(question(page)).toBeVisible();
    await expect(question(page)).toHaveAccessibleName('„Brief schreiben“ löschen?');
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    expect((await stored(page, 'ru-key')).id, 'Esc keeps it').toBe('ru-key');
  });
});
