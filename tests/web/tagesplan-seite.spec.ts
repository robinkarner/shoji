// The day plan's page (Paket r14-tp2, Auftrag runde14-1.1-tagesplan TP2 requirement 7 (c); TP-E9 to TP-E12; N291
// N231). Desktop, iPad and phone:
//  (a) the head of today, a day forward and back, „Heute“, a day of the week strip;
//  (b) the date: „Springen zu“ opens on the shown day, a picked day is shown;
//  (c) the address ?tag=: exactly that day, an invalid value counts as nothing, a step drops it;
//  (d) selection and details (from 768 px): the board's details beside the day (never over it), Esc and a press beside close them,
//      a switch of the view keeps them, on the left from the menu; the phone shows no panel;
//  (e) the menu „Ansicht · Tagesplan“: its rows, the dot while a column is hidden;
//  (f) a hidden day plan renders 0 times for a change on the board (counter case: the board's cards);
//  (g) readable at the touch (820, 390): the head's words whole, every control at least 44 px.
// The clock is the fixture's (fixClock: Friday 9 October 2026, 10:00, KW 41).

import type { Locator, Page, TestInfo } from '@playwright/test';

import { ansicht, ansichtMenue, ansichtMenueKnopf, kopfzeile } from './ansicht';
import { boxOf, expect, expectAddress, gotoReady, installRenderCounter, readRenderCount, SEED_ITEM, startRenderCount, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const dayPage = (page: Page): Locator => page.locator(`${SCENE} [data-dayplan="live"]`);
const eyebrow = (page: Page): Locator => dayPage(page).locator('[data-dayeyebrow]');
const titleButton = (page: Page): Locator => dayPage(page).getByRole('button', { name: /^Tag wählen: / });
const nav = (page: Page, name: 'Tag zurück' | 'Zu heute' | 'Tag vor'): Locator => dayPage(page).getByRole('button', { name, exact: true });
const stripDay = (page: Page, name: string | RegExp): Locator => dayPage(page).getByRole('radio', { name });
const openDetails = (page: Page): Locator => page.locator(`${SCENE} [data-side="details"][data-sidestate="open"]`);
const isTouch = (testInfo: TestInfo): boolean => testInfo.project.name === 'ipad' || testInfo.project.name === 'mobile';
const isPhone = (page: Page): boolean => page.viewportSize()!.width < 768;

/** A click with the mouse, a tap at the touch. */
async function press(page: Page, testInfo: TestInfo, target: Locator): Promise<void> {
  if (isTouch(testInfo)) await target.tap();
  else await target.click();
}

/** The title button names the shown day: long with the mouse and on the iPad, short on the phone. */
async function expectDay(page: Page, long: string, short: string): Promise<void> {
  await expect(titleButton(page)).toHaveAccessibleName(`Tag wählen: ${isPhone(page) ? short : long}`);
}

/** Waits until nothing tracked renders for ten frames. */
async function countsStill(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const before = JSON.stringify(await readRenderCount(page));
      await page.evaluate(() => new Promise<void>((r) => {
        let n = 0;
        const step = () => (++n >= 10 ? r() : requestAnimationFrame(step));
        requestAnimationFrame(step);
      }));
      return JSON.stringify(await readRenderCount(page)) === before;
    })
    .toBe(true);
}

test.describe('Tagesplan: Kopf und Tageswahl (r14-tp2, TP-E9, TP-E12)', { tag: ['@desktop', '@ipad', '@mobile', '@tagesplan'] }, () => {
  test('(a) heute, Tag vor und zurück, „Heute“, ein Tag im Wochenstreifen', async ({ page }, testInfo) => {
    await gotoReady(page, '/tagesplan');
    await expect(dayPage(page)).toBeVisible();
    await expect(eyebrow(page)).toHaveText('Heute · KW 41');
    await expectDay(page, 'Freitag, 9. Oktober', 'Fr, 9. Oktober');
    await expect(dayPage(page).getByRole('radio')).toHaveCount(7);
    await expect(stripDay(page, 'Freitag, 9. Oktober, heute')).toHaveAttribute('aria-checked', 'true');
    await press(page, testInfo, nav(page, 'Tag vor'));
    await expectDay(page, 'Samstag, 10. Oktober', 'Sa, 10. Oktober');
    await expect(eyebrow(page)).toHaveText('Geplant · KW 41');
    await press(page, testInfo, nav(page, 'Zu heute'));
    await expectDay(page, 'Freitag, 9. Oktober', 'Fr, 9. Oktober');
    await press(page, testInfo, nav(page, 'Tag zurück'));
    await press(page, testInfo, nav(page, 'Tag zurück'));
    await expectDay(page, 'Mittwoch, 7. Oktober', 'Mi, 7. Oktober');
    await expect(eyebrow(page)).toHaveText('Vergangen · KW 41');
    await press(page, testInfo, stripDay(page, 'Montag, 5. Oktober'));
    await expectDay(page, 'Montag, 5. Oktober', 'Mo, 5. Oktober');
    await expect(stripDay(page, 'Montag, 5. Oktober')).toHaveAttribute('aria-checked', 'true');
    await expect(dayPage(page).locator('[role="radio"][aria-checked="true"]')).toHaveCount(1);
    // the week strip follows the day into the next week
    for (let i = 0; i < 7; i++) await press(page, testInfo, nav(page, 'Tag vor'));
    await expect(eyebrow(page)).toHaveText('Geplant · KW 42');
    await expect(stripDay(page, 'Montag, 12. Oktober')).toHaveAttribute('aria-checked', 'true');
    await expectAddress(page, '/tagesplan');
    // the progress line and its stroke (ink2, never the accent: no fill in the accent's tone, N292 „ruhig“)
    await expect(dayPage(page).getByRole('progressbar', { name: 'Fortschritt des Tages' })).toBeVisible();
  });

  test('(b) Datum wählen: „Springen zu“ öffnet am gezeigten Tag, ein gewählter Tag wird gezeigt', async ({ page }, testInfo) => {
    await gotoReady(page, '/tagesplan');
    await press(page, testInfo, titleButton(page));
    const picker = page.locator('[role="dialog"][aria-label="Tag wählen"]').first();
    await expect(picker).toBeVisible();
    await expect(picker.locator('[data-dpcell="2026-10-09"]')).toHaveAttribute('aria-selected', 'true');
    await press(page, testInfo, picker.locator('[data-dpcell="2026-10-20"]'));
    await expect(picker).toHaveCount(0);
    await expectDay(page, 'Dienstag, 20. Oktober', 'Di, 20. Oktober');
    await expect(eyebrow(page)).toHaveText('Geplant · KW 43');
  });

  test('(c) Adresse mit ?tag=: genau dieser Tag, ungültige Werte zählen nicht, ein Schritt nimmt den Parameter weg', async ({ page }, testInfo) => {
    await gotoReady(page, '/tagesplan?tag=2026-10-14');
    await expectDay(page, 'Mittwoch, 14. Oktober', 'Mi, 14. Oktober');
    await expect(eyebrow(page)).toHaveText('Geplant · KW 42');
    await press(page, testInfo, nav(page, 'Tag vor'));
    await expectDay(page, 'Donnerstag, 15. Oktober', 'Do, 15. Oktober');
    await expectAddress(page, '/tagesplan');
    for (const bad of ['2026-02-31', 'morgen', '2026-1-5']) {
      await gotoReady(page, `/tagesplan?tag=${bad}`);
      await expectDay(page, 'Freitag, 9. Oktober', 'Fr, 9. Oktober');
    }
  });

  test('(c) der gewählte Tag bleibt beim Wechsel der Ansicht', async ({ page }, testInfo) => {
    await gotoReady(page, '/tagesplan');
    await press(page, testInfo, nav(page, 'Tag vor'));
    await expectDay(page, 'Samstag, 10. Oktober', 'Sa, 10. Oktober');
    await ansicht(page, 'Wochenboard');
    await ansicht(page, 'Kalender');
    await ansicht(page, 'Tagesplan');
    await expectDay(page, 'Samstag, 10. Oktober', 'Sa, 10. Oktober');
  });
});

test.describe('Tagesplan: Auswahl und Details (r14-tp2, TP-E10)', { tag: ['@desktop', '@ipad', '@tagesplan', '@details'] }, () => {
  test('(d) dieselben Details wie im Wochenboard neben dem Tag; Esc, Tipp daneben; Wechsel der Ansicht behält sie; links aus dem Menü', async ({ page }, testInfo) => {
    await gotoReady(page, `/tagesplan?item=${SEED_ITEM}`);
    const panel = openDetails(page);
    await expect(panel).toBeVisible();
    // beside the day, never over it: no overlay, the day keeps at least 360 px, the panel on the right by default
    await expect(page.locator(`${SCENE} [data-overlay="details"]`)).toHaveCount(0);
    await expect(panel).toHaveAttribute('data-sideedge', 'right');
    await expect.poll(async () => (await boxOf(panel)).width).toBeGreaterThan(300);
    const day = await boxOf(dayPage(page));
    const side = await boxOf(panel);
    expect(day.x + day.width, 'the day ends where the details begin').toBeLessThanOrEqual(side.x + 0.5);
    expect(day.width, 'the day keeps at least 360 px').toBeGreaterThanOrEqual(360);
    // the board's details (Form E: the section „Kategorie“ of DetailsPlace)
    await expect(panel.locator('[data-panel="details"]')).toBeVisible();
    await expect(panel.getByRole('group', { name: 'Kategorie', exact: true }).first()).toBeVisible();
    // Esc closes and the address loses ?item=
    await page.locator(`${SCENE} [data-daybody]`).hover({ force: true }).catch(() => undefined);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expectAddress(page, '/tagesplan');
    // a press on the free day closes them
    await gotoReady(page, `/tagesplan?item=${SEED_ITEM}`);
    await expect(openDetails(page)).toBeVisible();
    await press(page, testInfo, page.locator(`${SCENE} [data-daybody]`));
    await expect(openDetails(page)).toHaveCount(0);
    // a switch of the view keeps them: the board shows not the day plan's details (V061), back they stand with the address
    await gotoReady(page, `/tagesplan?item=${SEED_ITEM}`);
    await expect(openDetails(page)).toBeVisible();
    await ansicht(page, 'Wochenboard');
    await expect(openDetails(page)).toHaveCount(0);
    await ansicht(page, 'Tagesplan');
    await expect(openDetails(page)).toBeVisible();
    await expectAddress(page, new RegExp(`^/tagesplan\\?item=${SEED_ITEM}$`));
    // the side from the menu „Ansicht“: on the left, the day right of it
    const menu = await ansichtMenue(page);
    await press(page, testInfo, menu.getByRole('menuitemradio', { name: 'Details links' }));
    await page.keyboard.press('Escape').catch(() => undefined);
    await expect(openDetails(page)).toHaveAttribute('data-sideedge', 'left');
    await expect.poll(async () => (await boxOf(dayPage(page))).x - ((await boxOf(openDetails(page))).x + (await boxOf(openDetails(page))).width)).toBeGreaterThanOrEqual(-0.5);
    // deleted: the details close and the address loses ?item= (as on the board)
    await press(page, testInfo, openDetails(page).getByRole('button', { name: 'Element löschen' }));
    await expect(openDetails(page)).toHaveCount(0);
    await expectAddress(page, '/tagesplan');
  });

});

test.describe('Tagesplan: Auswahl am Handy (r14-tp2, TP-E10)', { tag: ['@mobile', '@tagesplan', '@details'] }, () => {
  test('(d) Handy: keine Leiste im Tagesplan (die Details sind dort eine eigene Seite)', async ({ page }) => {
    await gotoReady(page, `/tagesplan?item=${SEED_ITEM}`);
    await expect(dayPage(page)).toBeVisible();
    await expect(openDetails(page)).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-overlay="details"]`)).toHaveCount(0);
    const day = await boxOf(dayPage(page));
    expect(day.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 1);
  });
});

test.describe('Tagesplan: Menü „Ansicht“ (r14-tp2, TP-E11)', { tag: ['@desktop', '@ipad', '@mobile', '@tagesplan', '@kopfzeile'] }, () => {
  test('(e) Kopf „Ansicht · Tagesplan“, Erledigte, Kurznotizen, Details-Seite (ab 768 px), Spalten · alle Ansichten; Punkt bei ausgeblendeter Spalte', async ({ page }, testInfo) => {
    await gotoReady(page, '/tagesplan');
    await expect(ansichtMenueKnopf(page)).not.toHaveAttribute('aria-disabled', 'true');
    const menu = await ansichtMenue(page);
    await expect(menu.getByText('Ansicht · Tagesplan', { exact: true })).toBeVisible();
    await expect(menu.getByRole('menuitemcheckbox', { name: /^Erledigte anzeigen/ })).toBeVisible();
    await expect(menu.getByRole('menuitemcheckbox', { name: 'Kurznotizen im Element' })).toBeVisible();
    await expect(menu.getByRole('menuitemradio', { name: 'Details rechts' })).toHaveCount(isPhone(page) ? 0 : 1);
    await expect(menu.getByText('Spalten · alle Ansichten', { exact: true })).toBeVisible();
    const columns = menu.getByRole('menuitemcheckbox', { name: /^Spalte / });
    expect(await columns.count()).toBeGreaterThan(1);
    await expect(menu.getByRole('menuitem')).toHaveCount(0);
    // a hidden column: the dot at the button; shown again: gone
    await press(page, testInfo, columns.first());
    await page.keyboard.press('Escape');
    await expect(kopfzeile(page).locator('[data-menudot]')).toHaveCount(1);
    const again = await ansichtMenue(page);
    await press(page, testInfo, again.getByRole('menuitemcheckbox', { name: /^Spalte / }).first());
    await page.keyboard.press('Escape');
    await expect(kopfzeile(page).locator('[data-menudot]')).toHaveCount(0);
  });
});

test.describe('Tagesplan: leise im Hintergrund (r14-tp2 Anf. 6)', { tag: ['@desktop', '@tagesplan'] }, () => {
  test('(f) verborgen rendert der Tagesplan 0-mal bei einer Änderung im Wochenboard; Gegenfall: die Kasterl des Boards', async ({ page }) => {
    // r14-tp3: the timeline's parts too (the rail, its rows, the list without a clock time, the day plan's cards)
    const quiet = ['DayPlanLive', 'DayPage', 'DayHeaderImpl', 'DayRail', 'DayRowView', 'ItemRow', 'DayLoose', 'LooseCard', 'DayCardBody'];
    await installRenderCounter(page, [...quiet, 'CardView']);
    await gotoReady(page, '/tagesplan');
    await expect(dayPage(page)).toBeVisible();
    // r14-tp3: an element the day plan shows (a change of another day would not touch it even if it were awake)
    const ids = await dayPage(page).locator('[data-checkfor]').evaluateAll((els) => els.map((e) => e.getAttribute('data-checkfor') ?? '').filter((id) => id && !id.includes('~')));
    expect(ids.length, 'the day plan shows an element with a circle').toBeGreaterThan(0);
    await ansicht(page, 'Wochenboard');
    const check = page.locator(`${SCENE} [data-checkfor="${ids[0]}"]`).first();
    await expect(check).toBeVisible();
    await countsStill(page);
    await startRenderCount(page);
    await check.click();
    await countsStill(page);
    const counts = await readRenderCount(page);
    console.log(`[tp2] renders for a check on the board: ${JSON.stringify(counts)}`);
    expect(counts.CardView ?? 0, 'counter case: the board renders its card').toBeGreaterThan(0);
    for (const name of quiet) expect(counts[name] ?? 0, `${name} renders nothing while hidden`).toBe(0);
    // shown again: its head reads the change in the same step (it stands)
    await ansicht(page, 'Tagesplan');
    await expect(eyebrow(page)).toHaveText('Heute · KW 41');
  });
});

test.describe('Tagesplan: lesbar am Touch (r14-tp2)', { tag: ['@ipad', '@mobile', '@tagesplan'] }, () => {
  test('(g) Kopf ganz lesbar, jede Steuerung mindestens 44 px', async ({ page }) => {
    await gotoReady(page, '/tagesplan');
    const w = page.viewportSize()!.width;
    await expectLesbar(dayPage(page).locator('[data-daytitle] [role="heading"], [data-daytitle] [aria-level]').first(), { name: `${w} Titel` });
    await expectLesbar(eyebrow(page), { name: `${w} Zeile über dem Titel` });
    await expectLesbar(dayPage(page).locator('[data-dayprogress] > div').first(), { name: `${w} Fortschritt` });
    await expectTouchZiel(titleButton(page), 44, { name: `${w} Titel` });
    for (const name of ['Tag zurück', 'Zu heute', 'Tag vor'] as const) await expectTouchZiel(nav(page, name), 44, { name: `${w} ${name}` });
    for (const day of await dayPage(page).getByRole('radio').all()) await expectTouchZiel(day, 44, { name: `${w} ${await day.getAttribute('aria-label')}` });
  });

  // the longest short date („Do, 30. September“) at the narrowest phone and the phone held across (title, strip and ‹ › in one row)
  test('(g) das längste Datum ganz: 360 hoch und 844 × 390 quer', { tag: ['@mobile'] }, async ({ page }) => {
    for (const size of [{ width: 360, height: 800 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(size);
      await gotoReady(page, '/tagesplan?tag=2027-09-30');
      await expect(titleButton(page)).toHaveAccessibleName('Tag wählen: Do, 30. September');
      await expectLesbar(dayPage(page).locator('[data-daytitle] [role="heading"], [data-daytitle] [aria-level]').first(), { name: `${size.width} längstes Datum` });
      await expectTouchZiel(titleButton(page), 44, { name: `${size.width} Titel` });
    }
  });
});
