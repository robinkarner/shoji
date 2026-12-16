// The row „TAG“ / „Ganztägig“ of the calendar (Paket r14-kw, Auftrag runde14-1.1-marke-1 KE12): its items begin and end on the same
// lines as the items of their day below – the blocks of the time ranges in „Zeitbereiche“, the blocks of the hour grid in „Stunden“
// (± 0.5 px) – in Tag, 3 Tage and Woche. (Before: in „Zeitbereiche“ 2 px wider on both sides, in „Stunden“ 1 px on the right.)
// Scene: KW 41 (today Fri 9 Oct 2026): every day carries one all-day item, one item of „Vormittag“ and one appointment.

import type { Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { expect, gotoReady, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const DATES = ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11'];
const item = (id: string, n: number, extra: object) => ({ id, title: `Element ${n}`, columnId: 'col-1', week: '2026-W41', sortKey: `a${n.toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
const ITEMS = DATES.flatMap((date, i) => [
  item(`tag-${i}`, i, { date }),
  item(`bereich-${i}`, 10 + i, { date, timeRangeId: 'tr-vormittag' }),
  item(`uhr-${i}`, 20 + i, { date, start: '11:00', end: '12:30', kind: 'event' }),
]);

async function scene(page: Page): Promise<void> {
  await gotoReady(page, '/calendar?seed=42&weeks=2&cols=4&perCell=3');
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
    ITEMS,
  );
  await gotoReady(page, '/calendar');
}

interface DayEdges {
  /** The first item's left and the last item's right edge in the day's cell of the row, and of its items below. */
  row: { left: number; right: number } | null;
  below: { left: number; right: number } | null;
  more: boolean;
}

/** Per day of the shown page: where its items begin and end in the row „TAG“ and below. */
async function dayEdges(page: Page): Promise<DayEdges[]> {
  return page.evaluate((s) => {
    const row = document.querySelector(`${s} [data-alldayrow]`)!;
    const pages = [...document.querySelectorAll(`${s} [data-calpage="current"]`)];
    const inRow = pages.find((p) => row.contains(p))!;
    const body = pages.filter((p) => !row.contains(p) && p.querySelector('[data-itemid]')).pop();
    const span = (el: Element | undefined) => {
      const boxes = el ? [...el.querySelectorAll('[data-itemid]')].map((e) => e.getBoundingClientRect()) : [];
      return boxes.length ? { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) } : null;
    };
    return [...inRow.children].map((cell, i) => ({ row: span(cell), below: span(body?.children[i]), more: /^\+\d/.test([...cell.querySelectorAll('[role="button"]')].pop()?.textContent ?? '') }));
  }, SCENE);
}

test.describe('Zeile „TAG“: dieselben Kanten wie die Einträge darunter (KE12)', { tag: ['@desktop', '@ipad', '@mobile', '@kalender'] }, () => {
  for (const modus of ['Zeitbereiche', 'Stunden'] as const) {
    test(`${modus}: in Tag, 3 Tage und Woche links und rechts ± 0,5 px`, async ({ page }) => {
      await scene(page);
      await kalenderModus(page, modus);
      for (const view of ['Tag', '3 Tage', 'Woche']) {
        const button = page.locator(SCENE).getByRole('button', { name: view, exact: true }).filter({ visible: true }).first();
        if ((await button.getAttribute('aria-pressed')) !== 'true') {
          if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await button.tap();
          else await button.click();
        }
        await expect(button).toHaveAttribute('aria-pressed', 'true');
        const days = view === 'Tag' ? 1 : view === '3 Tage' ? 3 : 7;
        // the paged view has settled: two looks 100 ms apart are the same
        await expect
          .poll(async () => {
            const a = JSON.stringify(await dayEdges(page));
            await page.waitForTimeout(100);
            return (await dayEdges(page)).length === days && JSON.stringify(await dayEdges(page)) === a;
          })
          .toBe(true);
        const found = await dayEdges(page);
        let compared = 0;
        found.forEach((d, i) => {
          if (!d.row || !d.below || d.more) return;
          compared += 1;
          expect(Math.abs(d.row.left - d.below.left), `${modus}, ${view}, Tag ${i + 1}: links`).toBeLessThanOrEqual(0.5);
          expect(Math.abs(d.row.right - d.below.right), `${modus}, ${view}, Tag ${i + 1}: rechts`).toBeLessThanOrEqual(0.5);
        });
        expect(compared, view).toBe(days);
      }
    });
  }
});
