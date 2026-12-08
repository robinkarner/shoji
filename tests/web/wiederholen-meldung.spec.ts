// „Wiederholen“ in der Meldung nach einem Rückgängig (Paket r14-ko, Auftrag runde14-1.1-marke-1, KE3; Robin N257 „auch alles andere,
// was da irgendwie versteckt ist, muss man schon voll bedienen können“): am iPad hoch und am iPhone fehlt ↷ in der Leiste – dort ging
// Wiederholen nur über Halten auf ↶.
// - After „Rückgängig“ in a toast, after ↶ in the bar and after Strg+Z the toast „Rückgängig: …“ has exactly one button, „Wiederholen“:
//   one press brings the step back; „Wiederholt: …“ has none. In the sheet „Verschieben nach“ too (its toast over the scrim).
// - The button fits: readable, 44 px, inside the window at 360 px, off the „+“, off the bars.
// - A new change that says nothing itself (the details) takes the button away, the text stays.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts). Items replaced in the database (columns and ranges of the seed stay).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, holdPointOf, holdUntilLifted, scrimArmed, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const TODAY = '2026-10-09';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();

let n = 0;
const item = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [item('wm-a', 'col-1', 'Angebot schreiben', { date: TODAY }), item('wm-b', 'col-1', 'Unterlagen sortieren', { date: TODAY, timeRangeId: 'tr-vormittag' })];

const touch = () => test.info().project.name !== 'desktop';
const phone = () => test.info().project.name === 'mobile';
const toast = (page: Page): Locator => page.getByRole('alert');
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"], [data-panel="details"]`).filter({ visible: true }).first();
/** ↶ in the bar. */
const undoInBar = (page: Page): Locator => page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`).filter({ visible: true }).getByRole('button', { name: /^Rückgängig/ });

async function press(page: Page, loc: Locator): Promise<void> {
  if (touch()) await loc.tap();
  else await loc.click();
}

async function scene(page: Page, path: string): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=2&cols=4&perCell=3');
  await page.evaluate(
    (items) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          for (const s of ['items', 'recurrences', 'recurrence_days']) tx.objectStore(s).clear();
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

/** The item deleted by the bin of its details (the phone: of its page): the toast „Element gelöscht“ stands. */
async function deleteByBin(page: Page, id: string): Promise<void> {
  await scene(page, phone() ? `/item/${id}` : `/?item=${id}`);
  const d = details(page);
  await expect(d).toBeVisible();
  await page.waitForTimeout(400); // the route's or the panel's opening window (D12)
  await press(page, d.getByRole('button', { name: 'Element löschen', exact: true }));
  await expect(toast(page)).toContainText('Element gelöscht');
  await expect.poll(async () => (await stored(page, id)).id).toBeUndefined();
}

/** The toast „Rückgängig: …“ with exactly one button „Wiederholen“, readable and 44 px at the touch, whole in the window, off the „+“. */
async function expectRedoToast(page: Page, text: string): Promise<Locator> {
  await expect(toast(page)).toContainText(`Rückgängig: ${text}`);
  const buttons = toast(page).getByRole('button');
  await expect(buttons).toHaveCount(1);
  const redo = toast(page).getByRole('button', { name: 'Wiederholen', exact: true });
  await expect(redo).toBeVisible();
  if (touch()) {
    await expectLesbar(toast(page).getByText(/^Rückgängig: /).first(), { name: 'die Meldung „Rückgängig: …“' });
    await expectLesbar(redo.getByText('Wiederholen'), { name: '„Wiederholen“', ausnahme: { pruefung: 'breite', grund: 'ein Wort im Knopf, kein umbrechender Text' } });
    await expectTouchZiel(redo, 44, { name: '„Wiederholen“' });
  }
  const box = await boxOf(toast(page));
  const vp = page.viewportSize()!;
  expect(box.x, 'links im Fenster').toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, 'rechts im Fenster').toBeLessThanOrEqual(vp.width);
  // no control under it: the „+“ of the corner and the bars
  for (const other of await page.locator('[data-createfab], [role="toolbar"][aria-label="Kopfzeile"]').filter({ visible: true }).all()) {
    const o = await boxOf(other);
    const x = Math.min(box.x + box.width, o.x + o.width) - Math.max(box.x, o.x);
    const y = Math.min(box.y + box.height, o.y + o.height) - Math.max(box.y, o.y);
    expect(x > 0.5 && y > 0.5, 'die Meldung liegt auf keinem Knopf').toBe(false);
  }
  return redo;
}

test.describe('Meldung „Rückgängig: …“ mit „Wiederholen“ (KE3)', { tag: ['@desktop', '@ipad', '@mobile', '@board', '@details', '@handy'] }, () => {
  test('„Rückgängig“ in der Meldung, dann „Wiederholen“: je ein Tipp; „Wiederholt: …“ hat keinen Knopf', async ({ page }) => {
    await deleteByBin(page, 'wm-a');
    await press(page, toast(page).getByRole('button', { name: 'Rückgängig' }));
    await expect.poll(async () => (await stored(page, 'wm-a')).id).toBe('wm-a');
    const redo = await expectRedoToast(page, 'Element gelöscht');
    await press(page, redo);
    await expect.poll(async () => (await stored(page, 'wm-a')).id, { message: 'wiederholt' }).toBeUndefined();
    await expect(toast(page)).toContainText('Wiederholt: Element gelöscht');
    await expect(toast(page).getByRole('button')).toHaveCount(0);
  });

  test('↶ in der Leiste, dann „Wiederholen“ – auch dort, wo ↷ in der Leiste fehlt', async ({ page }) => {
    await deleteByBin(page, 'wm-a');
    if (phone()) await expect.poll(() => new URL(page.url()).pathname).not.toMatch(/^\/item\//);
    await press(page, undoInBar(page));
    await expect.poll(async () => (await stored(page, 'wm-a')).id).toBe('wm-a');
    const redo = await expectRedoToast(page, 'Element gelöscht');
    // the iPad upright and the phone have no ↷ in the bar
    if (touch()) await expect(page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`).filter({ visible: true }).getByRole('button', { name: /^Wiederholen/ })).toHaveCount(0);
    await press(page, redo);
    await expect.poll(async () => (await stored(page, 'wm-a')).id).toBeUndefined();
    await expect(toast(page)).toContainText('Wiederholt: Element gelöscht');
  });

  test('im Blatt „Verschieben nach“: die Meldung über dem Blatt, „Wiederholen“ nimmt den Tipp, das Blatt bleibt offen', async ({ page }) => {
    await scene(page, '/');
    if (touch()) {
      const card = phone() ? page.getByText('Angebot schreiben', { exact: true }).filter({ visible: true }).first() : page.locator(`${SCENE} [data-itemid="wm-a"]`).filter({ visible: true }).first();
      const at = phone() ? await boxOf(card).then((b) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })) : await holdPointOf(card);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
      expect(await holdUntilLifted(page), 'Halten hebt').toBe(true);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    } else await page.locator(`${SCENE} [data-itemid="wm-a"]`).first().click({ button: 'right', position: { x: 12, y: 12 } });
    const menu = page.getByRole('menu', { name: /^Element:/ });
    await expect(menu).toBeVisible();
    await scrimArmed(page);
    await press(page, menu.getByRole('menuitem', { name: 'Verschieben nach …' }));
    const sheet = page.getByRole('dialog', { name: 'Verschieben nach', exact: true });
    await expect(sheet).toBeVisible();
    await scrimArmed(page);
    await press(page, sheet.locator('[data-placepart="week"]').getByRole('button', { name: /^KW 42 ·/ }));
    await expect.poll(async () => (await stored(page, 'wm-a')).week).toBe('2026-W42');
    await press(page, toast(page).getByRole('button', { name: 'Rückgängig' }));
    await expect.poll(async () => (await stored(page, 'wm-a')).week).toBe(W41);
    const redo = toast(page).getByRole('button', { name: 'Wiederholen', exact: true });
    await expect(toast(page).getByRole('button')).toHaveCount(1);
    if (touch()) await expectTouchZiel(redo, 44, { name: '„Wiederholen“ im Blatt' });
    await press(page, redo);
    await expect.poll(async () => (await stored(page, 'wm-a')).week).toBe('2026-W42');
    await expect(sheet, 'das Blatt bleibt offen').toBeVisible();
    await expect(toast(page)).toContainText('Wiederholt: In KW 42 verschoben');
  });
});

test.describe('Meldung „Rückgängig: …“ am PC', { tag: ['@desktop', '@board', '@details'] }, () => {
  test('Strg+Z zeigt sie, eine stille Änderung in den Details nimmt den Knopf, der Text bleibt', async ({ page }) => {
    await deleteByBin(page, 'wm-a');
    await page.keyboard.press('Control+z');
    await expectRedoToast(page, 'Element gelöscht');
    // the details of the other item: a pick there is quiet
    await page.locator(`${SCENE} [data-itemid="wm-b"]`).first().click({ position: { x: 24, y: 10 } });
    await expect(details(page)).toBeVisible();
    await page.keyboard.press('Control+z').catch(() => undefined);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+y');
    await expect(toast(page)).toContainText('Wiederholt: ');
    await expect(toast(page).getByRole('button')).toHaveCount(0);
    // again an undo: its button stands – and goes with the quiet pick
    await page.keyboard.press('Control+z');
    await expectRedoToast(page, 'Element gelöscht');
    await page.locator(`${SCENE} [data-itemid="wm-b"]`).first().click({ position: { x: 24, y: 10 } });
    await details(page).getByRole('button', { name: 'Nur Tag', exact: true }).click();
    await expect.poll(async () => (await stored(page, 'wm-b')).timeRangeId).toBeUndefined();
    await expect(toast(page).getByRole('button', { name: 'Wiederholen', exact: true })).toHaveCount(0);
  });
});

test.describe('Meldung „Rückgängig: …“ am kleinen Handy', { tag: ['@mobile', '@handy', '@board'] }, () => {
  test('360 px: ganz lesbar, 44 px, nichts liegt darunter', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await deleteByBin(page, 'wm-a');
    await press(page, toast(page).getByRole('button', { name: 'Rückgängig' }));
    const redo = await expectRedoToast(page, 'Element gelöscht');
    await press(page, redo);
    await expect.poll(async () => (await stored(page, 'wm-a')).id).toBeUndefined();
  });
});
