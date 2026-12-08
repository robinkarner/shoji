// The columns and the done items in the calendar's menu „Ansicht“ (r14-kr3, E58; Auftrag runde14-1.0.2-teil-d Paket KR3, Abnahme
// (c); SA-K10): the check of a column's row never contradicts the picture –
// - a hidden column has no check; while „Ausgeblendete Spalten zeigen“ (the chip „trotzdem zeigen“) is on, its row says quietly on the
//   right „im Kalender gezeigt“ and its elements stand in the calendar; the group is named „Spalten · alle Ansichten“, because hiding
//   works in the week board too; the week board's menu stays as it was; beside a very long name the short „gezeigt“ stands whole;
// - the number beside „Erledigte anzeigen“ is that of the period shown: the days and the tray's week, in Woche, Tag and after paging.
// desktop, ipad (820) and mobile (390): readable and 44 px at the touch. Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { ansicht, ansichtMenueKnopf } from './ansicht';
import { expect, gotoReady, SEED_COLUMNS, test } from './fixtures';
import { SCENE, shownDays } from './kalenderWoche';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const T = new Date('2026-10-09T10:00:00+02:00').getTime();
let n = 0;
const item = (id: string, columnId: string, extra: object = {}) => ({ id, title: id, columnId, week: '2026-W41', sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
/** Done: Tuesday and Friday of KW 41 (two columns), one in its tray, one on Monday of KW 42; open ones beside them. */
const ITEMS = [
  item('ms-di', 'col-1', { date: '2026-10-06', doneAt: T }),
  item('ms-fr', 'col-2', { date: '2026-10-09', doneAt: T }),
  item('ms-fr-offen', 'col-2', { date: '2026-10-09' }),
  item('ms-ablage', 'col-1', { doneAt: T }),
  item('ms-ablage-offen', 'col-1'),
  item('ms-kw42', 'col-1', { week: '2026-W42', date: '2026-10-12', doneAt: T }),
];
/** The hidden column: the one of 'col-2'. */
const HIDDEN = SEED_COLUMNS[1];

const touch = () => !!test.info().project.use.hasTouch;
async function press(l: Locator): Promise<void> {
  if (touch()) await l.tap();
  else await l.click();
}
const menu = (page: Page) => page.getByRole('menu', { name: 'Ansicht', exact: true });
const columnRow = (page: Page, name: string) => menu(page).getByRole('menuitemcheckbox', { name: new RegExp(`^Spalte ${name.replace(/[/]/g, '\\/')}`) });

async function openMenu(page: Page): Promise<void> {
  await press(ansichtMenueKnopf(page));
  await expect(menu(page)).toBeVisible();
}
async function closeMenu(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveCount(0);
}

/** The number beside „Erledigte anzeigen“. */
async function doneNumber(page: Page): Promise<number> {
  await openMenu(page);
  const row = menu(page).getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ });
  const name = (await row.getAttribute('aria-label')) ?? '';
  const count = Number(/, (\d+) erledigte?s?$/.exec(name)?.[1] ?? 0);
  if (count > 0) await expect(row).toContainText(String(count));
  await closeMenu(page);
  return count;
}

/** The seed's columns with these items only. */
async function scene(page: Page): Promise<void> {
  await gotoReady(page, '/calendar?seed=42&weeks=2&cols=4&perCell=3');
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
  await calendar(page);
}

async function calendar(page: Page): Promise<void> {
  await gotoReady(page, '/calendar');
  await expect(page.locator(`${SCENE} [data-calpage="current"]`).first()).toBeVisible({ timeout: 60_000 });
  await press(span(page, 'Woche'));
  await expect.poll(async () => (await shownDays(page)).length).toBe(7);
}

const span = (page: Page, name: 'Tag' | 'Woche'): Locator => page.locator(SCENE).getByRole('button', { name, exact: true }).filter({ visible: true }).first();
/** „Ausgeblendete Spalten zeigen“ in the settings (the setting behind „trotzdem zeigen“). */
async function showHidden(page: Page, on: 'An' | 'Aus'): Promise<void> {
  await gotoReady(page, '/settings');
  const choice = page.locator(`[aria-label="Ausgeblendete Spalten zeigen: ${on}"]`);
  await choice.scrollIntoViewIfNeeded();
  await press(choice);
  await expect(choice).toHaveAttribute('aria-pressed', 'true');
}
const inCalendar = (page: Page, id: string) => page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${id}"]`);

test.describe('Kalendermenü: Spalten und Erledigte (E58)', { tag: ['@desktop', '@ipad', '@mobile', '@kalender', '@kopfzeile'] }, () => {
  test('der Haken widerspricht dem Bild nicht: ausgeblendet ohne Haken, mit „trotzdem zeigen“ steht „im Kalender gezeigt“', async ({ page }) => {
    await scene(page);
    await expect(inCalendar(page, 'ms-fr')).toHaveCount(1);
    await openMenu(page);
    await expect(menu(page).getByText('Spalten · alle Ansichten', { exact: true })).toBeVisible();
    for (const name of SEED_COLUMNS) await expect(columnRow(page, name), name).toHaveAttribute('aria-checked', 'true');
    await expect(menu(page).getByText('im Kalender gezeigt')).toHaveCount(0);
    // hidden: no check, and the column's elements leave the calendar
    await press(columnRow(page, HIDDEN));
    await expect(columnRow(page, HIDDEN)).toHaveAttribute('aria-checked', 'false');
    await expect(columnRow(page, HIDDEN)).toHaveAccessibleName(`Spalte ${HIDDEN}`);
    await expect(menu(page).getByText('im Kalender gezeigt')).toHaveCount(0);
    await closeMenu(page);
    await expect(inCalendar(page, 'ms-fr')).toHaveCount(0);

    await showHidden(page, 'An');
    await calendar(page);
    await expect(inCalendar(page, 'ms-fr'), 'shown all the same').toHaveCount(1);
    await openMenu(page);
    const row = columnRow(page, HIDDEN);
    await expect(row).toHaveAttribute('aria-checked', 'false');
    await expect(row).toHaveAccessibleName(`Spalte ${HIDDEN}, im Kalender gezeigt`);
    const note = row.getByText('im Kalender gezeigt', { exact: true });
    await expect(note).toBeVisible();
    // quietly at the right end: within the row, its end where the checks end
    const r = (await row.boundingBox())!;
    const b = (await note.boundingBox())!;
    expect(Math.abs(r.x + r.width - 10 - (b.x + b.width)), 'it ends where the checks end').toBeLessThanOrEqual(0.5);
    if (touch()) {
      await expectTouchZiel(row, 44, { name: `Zeile „${HIDDEN}“` });
      await expectLesbar(note, { name: 'im Kalender gezeigt' });
      await expectLesbar(menu(page).getByText('Spalten · alle Ansichten', { exact: true }), { name: 'Spalten · alle Ansichten' });
    }
    // shown again: the check, no note
    await press(row);
    await expect(columnRow(page, HIDDEN)).toHaveAttribute('aria-checked', 'true');
    await expect(menu(page).getByText('im Kalender gezeigt')).toHaveCount(0);
    await closeMenu(page);
  });

  // R14-KR3-B3, G1: beside a very long name even „gezeigt“ was cut or pushed out – neither a check nor a word
  test('sehr lange Spaltennamen: „gezeigt“ steht ganz, der Name endet davor mit „…“', async ({ page }) => {
    const LONG = ['Langfristige Planung und Vorsorge', 'Interessen, Projekte und Weiterbildung'];
    await scene(page);
    await page.evaluate(
      (names) =>
        new Promise<void>((resolve, reject) => {
          const req = indexedDB.open('boardy');
          req.onerror = () => reject(req.error);
          req.onsuccess = () => {
            const db = req.result;
            const tx = db.transaction('columns', 'readwrite');
            const store = tx.objectStore('columns');
            names.forEach((name, i) => {
              const get = store.get(`col-${i + 1}`);
              get.onsuccess = () => store.put({ ...get.result, name });
            });
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
        }),
      LONG,
    );
    await calendar(page);
    await openMenu(page);
    for (const name of LONG) await press(columnRow(page, name));
    await closeMenu(page);
    await showHidden(page, 'An');
    await calendar(page);
    const widths = test.info().project.name === 'mobile' ? [390, 360] : [page.viewportSize()!.width];
    for (const width of widths) {
      await page.setViewportSize({ width, height: page.viewportSize()!.height });
      await openMenu(page);
      for (const name of LONG) {
        const row = columnRow(page, name);
        await expect(row).toHaveAttribute('aria-checked', 'false');
        await expect(row).toHaveAccessibleName(`Spalte ${name}, im Kalender gezeigt`);
        const note = row.getByText('gezeigt', { exact: true });
        const r = (await row.boundingBox())!;
        const b = (await note.boundingBox())!;
        const label = (await row.getByText(name, { exact: true }).boundingBox())!;
        expect(await note.evaluate((el) => el.scrollWidth - el.clientWidth), `${name} (${width}): the word is whole`).toBeLessThanOrEqual(0);
        expect(Math.abs(r.x + r.width - 10 - (b.x + b.width)), `${name} (${width}): it ends where the checks end`).toBeLessThanOrEqual(0.5);
        expect(label.x + label.width, `${name} (${width}): the name ends before it`).toBeLessThanOrEqual(b.x);
        expect(label.width, `${name} (${width}): most of the name stays`).toBeGreaterThanOrEqual(140);
        if (touch()) await expectLesbar(note, { name: `gezeigt neben „${name}“` });
      }
      await closeMenu(page);
    }
  });

  test('das Menü des Wochenboards bleibt: „Spalten“, kein „im Kalender gezeigt“; dort ist die Spalte weg', async ({ page }) => {
    await scene(page);
    await openMenu(page);
    await press(columnRow(page, HIDDEN));
    await closeMenu(page);
    await showHidden(page, 'An');
    await gotoReady(page, '/');
    await openMenu(page);
    await expect(menu(page).getByText('Spalten', { exact: true })).toBeVisible();
    await expect(menu(page).getByText('Spalten · alle Ansichten')).toHaveCount(0);
    await expect(columnRow(page, HIDDEN)).toHaveAttribute('aria-checked', 'false');
    await expect(menu(page).getByText(/gezeigt/)).toHaveCount(0);
    await closeMenu(page);
    await expect(page.locator(`${SCENE} [data-itemid="ms-fr"]`).filter({ visible: true })).toHaveCount(0);
  });

  test('die Zahl bei „Erledigte anzeigen“ ist die des gezeigten Zeitraums, im Wochenboard die der Wochen', async ({ page }) => {
    await scene(page);
    // KW 41: Tuesday, Friday and one in the tray
    expect(await doneNumber(page)).toBe(3);
    // Friday alone: its own and the tray's
    await press(page.locator(`${SCENE} [data-calpage="current"] [data-dayopen="2026-10-09"]`));
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9']);
    expect(await doneNumber(page)).toBe(2);
    // the next day: the tray's alone
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => shownDays(page)).toEqual(['Sa 10']);
    expect(await doneNumber(page)).toBe(1);
    // the next week: Monday's
    await press(span(page, 'Woche'));
    await expect.poll(async () => (await shownDays(page)).length).toBe(7);
    await page.keyboard.press('ArrowRight');
    await expect.poll(async () => (await shownDays(page))[0]).toBe('Mo 12');
    expect(await doneNumber(page)).toBe(1);
    // the week board counts its loaded weeks, as before
    await ansicht(page, 'Wochenboard');
    expect(await doneNumber(page)).toBe(4);
  });
});
