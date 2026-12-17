// „Uhrzeit …“ in a time range (r14-gl3 part F, G-E12; N372): an element of the range „Abendaktivität“ (18:00–22:00) that
// changes to a clock time starts at its range's start – 18:00 with the default duration – instead of 09:00, so its block stays in
// the evening; the details open and „Von“ has the focus, as before. Without a range it stays 09:00 (r12-p18.spec.ts, P18-B1).
// Scene: the seed's week 41 replaced by one element on Thursday 8 October in the range „Abendaktivität“.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const ITEM = { id: 'uz-abend', title: 'Abendlauf', columnId: 'col-1', week: '2026-W41', sortKey: 'a1', date: '2026-10-08', timeRangeId: 'tr-abend', createdAt: T, updatedAt: T };

interface Stored {
  id: string;
  start?: string;
  end?: string;
  timeRangeId?: string;
}

async function scene(page: Page): Promise<void> {
  await gotoReady(page, '/?seed=42&weeks=2&cols=4&perCell=3');
  await page.evaluate(
    (row) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          tx.objectStore('items').clear();
          tx.objectStore('recurrences').clear();
          tx.objectStore('recurrence_days').clear();
          tx.objectStore('items').put(row);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    ITEM,
  );
  await gotoReady(page, '/calendar');
  await page.waitForTimeout(300);
}

function stored(page: Page, id: string): Promise<Stored | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<Stored | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('items', 'readonly').objectStore('items').get(key);
          get.onsuccess = () => {
            resolve(get.result as Stored | undefined);
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    id,
  );
}

const coarse = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches);
async function press(page: Page, target: Locator): Promise<void> {
  if (await coarse(page)) await target.tap();
  else await target.click();
}

test.describe('„Uhrzeit …“ im Zeitbereich (r14-gl3, G-E12)', { tag: ['@desktop', '@ipad', '@kalender'] }, () => {
  test('ein Element im Abend: „Uhrzeit …“ setzt 18:00, die Details öffnen mit „Von“ im Fokus, der Block bleibt im Abend', async ({ page }) => {
    await scene(page);
    const block = page.locator(`${CUR} [data-itemid="${ITEM.id}"]`).first();
    await expect(block).toBeVisible();
    await press(page, block);
    const card = page.locator(`${SCENE} [data-detailcard]`).first();
    await expect(card).toBeVisible();
    await press(page, card.getByRole('button', { name: /^Zeit: / }));
    // a row with a check (ContextMenu: `checked` makes it a menuitemradio)
    await press(page, page.getByRole('menuitemradio', { name: /^Uhrzeit …/ }).filter({ visible: true }).first());
    // the range's start with the default duration (60 min), the range left (a clock time), one write
    await expect.poll(async () => (await stored(page, ITEM.id))?.start).toBe('18:00');
    const after = (await stored(page, ITEM.id))!;
    expect({ start: after.start, end: after.end, timeRangeId: after.timeRangeId }).toEqual({ start: '18:00', end: '19:00', timeRangeId: undefined });
    // the details open at „Von“, as before (openTimeField)
    const from = page.getByRole('textbox', { name: 'Von' }).filter({ visible: true }).first();
    await expect(from).toHaveValue('18:00');
    await expect(from).toBeFocused();
    // the block stays in the evening's section of its day (before: 09:00 took it up into „Vormittag“)
    const evening = await boxOf(page.locator(`${CUR} [aria-label="Abendaktivität"]`).first());
    const moved = await boxOf(page.locator(`${CUR} [data-itemid="${ITEM.id}"]`).first());
    const mid = moved.y + moved.height / 2;
    expect(mid >= evening.y && mid <= evening.y + evening.height, `Block bei ${Math.round(mid)}, Abend ${Math.round(evening.y)}–${Math.round(evening.y + evening.height)}`).toBe(true);
  });
});
