// Helpers for the compartment „Heute“ (r13-g21; Auftrag runde13-los-m „Für alle Pakete“ Punkt 5: only here, never in
// tests/web/fixtures.ts): a fixed clock on a Wednesday through fixClock (never page.clock; r13-g23: any moment, e.g. shortly before
// midnight – the clock runs on, so the app's day clock turns the day by itself) and a board whose column „Alltag“ has
// the kind „Heute“ – written to the database in the form the store action setColumnSlots(…, 'today') stores (one compartment
// { id, label: 'Heute' } without a weekday, slotMode 'today'), then the board loads again. The kind could not be chosen before G22;
// since then the specs still make the column this way (no dialog in the way), the choice itself is tested in fach-heute-handy.

import type { Page } from '@playwright/test';

import { expect, fixClock, gotoReady } from './fixtures';

/** Wednesday 4 November 2026, 10:00 Vienna (KW 45: Mo 2 … So 8). */
export const HEUTE_NOW = new Date('2026-11-04T10:00:00+01:00').getTime();
export const HEUTE_DATE = '2026-11-04';
export const HEUTE_WEEK = '2026-W45';
export const HEUTE_PREV_WEEK = '2026-W44';
export const HEUTE_NEXT_WEEK = '2026-W46';
export const HEUTE_MONDAY = '2026-11-02';
export const HEUTE_THURSDAY = '2026-11-05';
/** The frame's name on that day (todayFrameLabel). */
export const HEUTE_FRAME_LABEL = 'Heute · Mi 4.';

/** Ids of the scene: the „Heute“ column, its compartment, the two plain columns. */
export const HEUTE_COLUMN = 'col-alltag';
export const HEUTE_SLOT = 'fach-heute';
export const UNI_COLUMN = 'col-uni';
export const SPORT_COLUMN = 'col-sport';

const T = HEUTE_NOW - 86_400_000 * 10;

/** A column of the kind „Heute“ as the store keeps it (G17-E2: exactly one compartment without a weekday). */
export function heuteColumn(id: string, name: string, order: number): Record<string, unknown> {
  return { id, name, colorKey: 'violet', order, slots: [{ id: HEUTE_SLOT, label: 'Heute' }], slotMode: 'today', createdAt: T, updatedAt: T };
}

let seq = 0;
/**
 * A stored item of the scene (`extra`: date, kind, doneAt, times …). Its sort key follows the order of creation and is a valid
 * fractional index (r13-g23: „a0“ + fraction ending in „1“ – „a010“ ended in 0, and „holen“ appending behind it threw
 * „invalid order key“).
 */
export function heuteItem(id: string, columnId: string, week: string, title: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  seq++;
  return { id, title, columnId, week, sortKey: `a0${seq.toString(36).padStart(3, '0')}1`, createdAt: T, updatedAt: T, ...extra };
}

/**
 * The standard scene of G21: „Uni“, „Alltag“ (kind „Heute“), „Sport“; in KW 45 in „Alltag“ Wednesday's card, an open task of
 * Monday with a time, Monday done, a Monday appointment, Thursday and one without a date; one card each in KW 44 and KW 46.
 */
export function heuteSceneData(): { columns: Record<string, unknown>[]; items: Record<string, unknown>[] } {
  const plain = (id: string, name: string, order: number, colorKey: string) => ({ id, name, colorKey, order, createdAt: T, updatedAt: T });
  return {
    columns: [plain(UNI_COLUMN, 'Uni', 0, 'blue'), heuteColumn(HEUTE_COLUMN, 'Alltag', 1), plain(SPORT_COLUMN, 'Sport', 2, 'green')],
    items: [
      heuteItem('h-mi', HEUTE_COLUMN, HEUTE_WEEK, 'Arzt anrufen', { date: HEUTE_DATE }),
      heuteItem('h-mo', HEUTE_COLUMN, HEUTE_WEEK, 'Steuer abgeben', { date: HEUTE_MONDAY, start: '09:00', end: '10:00' }),
      heuteItem('h-mo-done', HEUTE_COLUMN, HEUTE_WEEK, 'Müll raus', { date: HEUTE_MONDAY, doneAt: HEUTE_NOW - 86_400_000 * 2 }),
      heuteItem('h-mo-event', HEUTE_COLUMN, HEUTE_WEEK, 'Elternabend', { date: HEUTE_MONDAY, kind: 'event', start: '18:00', end: '19:00' }),
      heuteItem('h-do', HEUTE_COLUMN, HEUTE_WEEK, 'Wäsche', { date: HEUTE_THURSDAY }),
      heuteItem('h-free', HEUTE_COLUMN, HEUTE_WEEK, 'Bücher zurück'),
      heuteItem('h-prev', HEUTE_COLUMN, HEUTE_PREV_WEEK, 'Rad putzen'),
      heuteItem('h-next', HEUTE_COLUMN, HEUTE_NEXT_WEEK, 'Geschenk kaufen'),
      heuteItem('u-1', UNI_COLUMN, HEUTE_WEEK, 'Skript lesen'),
      heuteItem('u-2', UNI_COLUMN, HEUTE_NEXT_WEEK, 'Übung 3'),
      heuteItem('s-1', SPORT_COLUMN, HEUTE_WEEK, 'Laufen'),
    ],
  };
}

/**
 * Fixes the clock on Wednesday 4 Nov 2026 – before the page loads (the fixture's own clock stays underneath it). r13-g23: `now`
 * another moment (shortly before midnight); the clock runs on from it at every load of the page.
 */
export async function heuteClock(page: Page, now = HEUTE_NOW): Promise<void> {
  await fixClock(page, now);
}

/**
 * Columns and items replaced in the database, then the board loads again (on the clock of heuteClock). r13-g22: below 768 px the
 * phone's board – ready when the page of today's week shows the column „Alltag“. r13-g23: `now` and the week of that day (`week`).
 */
export async function heuteScene(page: Page, data = heuteSceneData(), opts: { now?: number; week?: string } = {}): Promise<void> {
  const week = opts.week ?? HEUTE_WEEK;
  await heuteClock(page, opts.now);
  await gotoReady(page, '/');
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['columns', 'items'], 'readwrite');
          tx.objectStore('items').clear();
          for (const r of a.items) tx.objectStore('items').put(r);
          tx.objectStore('columns').clear();
          for (const c of a.columns) tx.objectStore('columns').put(c);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    data,
  );
  await gotoReady(page, '/');
  if ((page.viewportSize()?.width ?? 1440) < 768) {
    await expect(page.locator(`[data-tabscene="active"] [data-mpage="${week}"]`).getByRole('button', { name: /^Alltag, / })).toBeVisible();
    return;
  }
  await expect(page.locator(`[data-tabscene="active"] [data-colhead="${HEUTE_COLUMN}"]`)).toBeVisible();
}

export interface StoredHeuteItem {
  id: string;
  columnId: string;
  week: string;
  date?: string;
  start?: string;
  end?: string;
  timeRangeId?: string;
  slotId?: string;
}

/** r13-g23: every item as stored now, by id (a new day must change none of them). */
export async function storedHeuteItems(page: Page): Promise<Record<string, Record<string, unknown>>> {
  return page.evaluate(
    () =>
      new Promise<Record<string, Record<string, unknown>>>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items', 'readonly').objectStore('items').getAll();
          all.onsuccess = () => {
            const out: Record<string, Record<string, unknown>> = {};
            for (const r of all.result as Record<string, unknown>[]) out[String(r.id)] = r;
            resolve(out);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

/** An item as stored now. */
export async function storedHeuteItem(page: Page, id: string): Promise<StoredHeuteItem | undefined> {
  return page.evaluate(
    (key) =>
      new Promise<StoredHeuteItem | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('items', 'readonly').objectStore('items').get(key);
          g.onsuccess = () => {
            resolve(g.result as StoredHeuteItem | undefined);
            db.close();
          };
          g.onerror = () => reject(g.error);
        };
      }),
    id,
  );
}
