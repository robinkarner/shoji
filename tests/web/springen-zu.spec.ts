// The window „Springen zu“ of the week board and the calendar (Paket r14-kw, Auftrag runde14-1.1-marke-1 KE6; R14-HW-G1, R14-HW-G2):
// one part in both views. The clock stands on Fri 9 Oct 2026 (KW 41).
// - Under the field stands the shown week (or day) in words, never an empty strip (at most 12 px between the parts of the window).
// - The buttons stand in columns of one width; only weeks where a week is chosen, with Heute and Morgen where a day is.
// - From 590 px the sheet is at most 420 px wide and in the middle; on the phone across (844 × 390) the field and the buttons stand on
//   the left, the month on the right, and nothing scrolls.

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, test } from './fixtures';
import { shownDays } from './kalenderWoche';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const WEEKS = ['Vorige Woche', 'Diese Woche', 'Nächste Woche', 'In 2 Wochen', 'In 4 Wochen'];
const DAYS = ['Heute', 'Morgen', ...WEEKS];

const coarse = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches);
async function press(page: Page, target: Locator): Promise<void> {
  if (await coarse(page)) await target.tap();
  else await target.click();
}

const win = (page: Page) => page.locator('[role="dialog"][data-datepicker]');
const line = (page: Page) => win(page).locator('[data-dppreview]');
const buttons = (page: Page) => win(page).locator('[data-dpquick]');

interface Place {
  name: string;
  path: string;
  mode?: 'Tag' | '3 Tage' | 'Woche';
  labels: string[];
  words: RegExp;
}
const BOARD: Place = { name: 'Wochenboard', path: '/', labels: WEEKS, words: /^KW 41 · 5\.–11\.\sOkt$/ };
const WEEK: Place = { name: 'Kalender, Woche', path: '/calendar', mode: 'Woche', labels: WEEKS, words: /^KW 41 · 5\.–11\.\sOkt$/ };
const DAY: Place = { name: 'Kalender, Tag', path: '/calendar', mode: 'Tag', labels: DAYS, words: /^Freitag, 9\. Oktober · KW 41$/ };
const THREE: Place = { name: 'Kalender, 3 Tage', path: '/calendar', mode: '3 Tage', labels: DAYS, words: /^Freitag, 9\. Oktober · KW 41$/ };

/** Opens the window at `place` with the trigger every width has (the corner, the phone's week title, the calendar's title). */
async function openAt(page: Page, place: Place): Promise<void> {
  await gotoReady(page, place.path);
  if (place.mode) {
    const mode = page.locator(SCENE).getByRole('button', { name: place.mode, exact: true }).filter({ visible: true }).first();
    if ((await mode.getAttribute('aria-pressed')) !== 'true') await press(page, mode);
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
    // R14-KW-B1: the switch shows the choice at once, the calendar follows a moment later – wait until it shows 1, 3 or 7 days
    const days = place.mode === 'Tag' ? 1 : place.mode === '3 Tage' ? 3 : 7;
    await expect.poll(async () => (await shownDays(page)).length, { message: `${place.mode}: ${days} Tage zu sehen` }).toBe(days);
  }
  await press(page, page.locator(SCENE).getByRole('button', { name: place.path === '/' ? /^Woche wählen/ : /^Woche oder Tag wählen/ }).filter({ visible: true }).first());
  await expect(win(page)).toBeVisible();
}

/** The parts of the window from top to bottom, as they are seen (a button by its face), and their distances. */
async function parts(page: Page) {
  return win(page).evaluate((panel) => {
    const of = (el: Element | null | undefined) => {
      const r = el!.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
    };
    const field = of(panel.querySelector('[data-dpinput]'));
    const words = of(panel.querySelector('[data-dppreview]'));
    const faces = [...panel.querySelectorAll('[data-dpquick]')].map((b) => of(b.firstElementChild));
    const month = of(panel.querySelector('[data-dpmonth]')?.parentElement);
    const grid = of(panel.querySelector('[role="grid"]'));
    let scrolls = panel.scrollHeight - panel.clientHeight >= 1 || panel.scrollWidth - panel.clientWidth >= 1;
    for (const el of panel.querySelectorAll('*')) if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight - el.clientHeight >= 1 && el.tagName !== 'INPUT') scrolls = true;
    return { panel: of(panel), field, words, faces, month, grid, scrolls };
  });
}

/** Requirement 1: the rows of buttons in columns of one width, no strip over 12 px, no button alone unless their number is odd. */
async function expectTidy(page: Page, place: Place): Promise<void> {
  await expect(buttons(page)).toHaveText(place.labels);
  await expect(line(page)).toHaveText(place.words);
  const p = await parts(page);
  const what = place.name;
  expect(p.words.top - p.field.bottom, `${what}: Feld bis Worte`).toBeLessThanOrEqual(12);
  expect(p.words.height, `${what}: eine Zeile`).toBeLessThanOrEqual(22);
  const rows = new Map<number, typeof p.faces>();
  for (const f of p.faces) rows.set(Math.round(f.top), [...(rows.get(Math.round(f.top)) ?? []), f]);
  const tops = [...rows.keys()].sort((a, b) => a - b);
  expect(tops[0] - p.words.bottom, `${what}: Worte bis Knöpfe`).toBeLessThanOrEqual(12);
  expect(tops[0] - p.words.bottom).toBeGreaterThanOrEqual(0);
  for (let i = 1; i < tops.length; i += 1) expect(tops[i] - rows.get(tops[i - 1])![0].bottom, `${what}: Zeilen der Knöpfe`).toBeLessThanOrEqual(12);
  const widths = p.faces.map((f) => f.width);
  expect(Math.max(...widths) - Math.min(...widths), `${what}: gleich breite Spalten`).toBeLessThanOrEqual(0.5);
  // the columns line up: every button begins on one of the first full row's lines
  const full = [...rows.values()].reduce((a, b) => (b.length > a.length ? b : a));
  for (const f of p.faces) expect(Math.min(...full.map((g) => Math.abs(g.left - f.left))), `${what}: Spaltenkante`).toBeLessThanOrEqual(0.5);
  const alone = [...rows.values()].filter((r) => r.length === 1).length;
  expect(alone, `${what}: einzelne Knöpfe`).toBeLessThanOrEqual(place.labels.length % 2);
  expect(p.scrolls, `${what}: nichts rollt`).toBe(false);
}

test.describe('„Springen zu“ in Wochenboard und Kalender (KE6)', { tag: ['@desktop', '@ipad', '@mobile', '@board', '@kalender', '@handy'] }, () => {
  for (const place of [BOARD, WEEK, DAY, THREE]) {
    test(`${place.name}: Worte statt Lücke, Knöpfe in gleich breiten Spalten, nichts rollt`, async ({ page }) => {
      await openAt(page, place);
      await expectTidy(page, place);
      if (await coarse(page)) {
        for (const label of place.labels) {
          await expectTouchZiel(buttons(page).filter({ hasText: label }), 44, { name: label });
          await expectLesbar(buttons(page).getByText(label, { exact: true }), { name: label, ausnahme: { pruefung: 'breite', grund: 'ein Knopf mit zwei Wörtern in einer Zeile, ganz lesbar' } });
        }
        await expectTouchZiel(win(page).locator('[data-dpprev]'), 44, { name: 'Voriger Monat' });
        await expectTouchZiel(win(page).locator('[data-dpkw="2026-W42"]'), 44, { name: 'KW 42' });
        await expectTouchZiel(win(page).locator('[data-dpcell="2026-10-14"]'), 44, { name: '14. Oktober' });
        await expectLesbar(line(page), { name: 'Zielwoche in Worten' });
      }
    });
  }

  test('Wochenboard und Kalender „Woche“ gleich: Maße, Lage der Teile und Wörter im Fenster', async ({ page }) => {
    const shape = async (place: Place) => {
      await openAt(page, place);
      const p = await parts(page);
      const rel = (r: { left: number; top: number; width: number; height: number }) => [r.left - p.panel.left, r.top - p.panel.top, r.width, r.height].map((v) => Math.round(v * 2) / 2);
      return { panel: [p.panel.width, p.panel.height], field: rel(p.field), words: rel(p.words), faces: p.faces.map(rel), month: rel(p.month), grid: rel(p.grid), texts: await buttons(page).allTextContents(), line: await line(page).textContent() };
    };
    const board = await shape(BOARD);
    expect(await shape(WEEK)).toEqual(board);
  });

  test('Tippen: die Zeile sagt, was Enter nimmt, oder warum nicht – in einer Zeile; nichts darunter bewegt sich', async ({ page }) => {
    await openAt(page, BOARD);
    const field = win(page).locator('[data-dpinput]');
    const sheetTouch = (await coarse(page)) && (await win(page).getAttribute('data-datepicker')) === 'sheet';
    await field.click();
    const top = async () => (await boxOf(buttons(page).first())).y - (await boxOf(field)).y;
    const rest = await top();
    for (const [text, words, kind] of [
      ['kw 46', /^KW 46 · 9\.–15\.\sNov$/, 'pick'],
      ['KW 5 2028', /^KW 5 · 31\.\sJän\s– 6\.\sFeb\s2028$/, 'pick'],
      ['30.9.2027', 'Do, 30. September 2027 · KW 39', 'pick'],
      ['abc', 'Nicht erkannt – z. B. KW 46, 15.11.', 'error'],
      ['', /^KW 41 · 5\.–11\.\sOkt$/, 'empty'],
    ] as const) {
      await field.fill(text);
      await expect(line(page)).toHaveAttribute('data-dppreview', kind);
      await expect(line(page)).toHaveText(words);
      expect((await boxOf(line(page))).height, `„${text}“: eine Zeile`).toBeLessThanOrEqual(22);
      expect(Math.abs((await top()) - rest), `„${text}“: die Knöpfe bleiben`).toBeLessThanOrEqual(0.5);
    }
    // at the phone the month folds away while typing (G27-E4), the window stays
    if (sheetTouch) await expect(win(page).locator('[role="grid"]')).toHaveCount(0);
    await field.fill('kw 43');
    await field.press('Enter');
    await expect(win(page)).toHaveCount(0);
  });

  test('eine Woche aus den Knöpfen springt dorthin', async ({ page }) => {
    await openAt(page, WEEK);
    await press(page, buttons(page).filter({ hasText: 'Nächste Woche' }));
    await expect(win(page)).toHaveCount(0);
    await expect(page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: KW 42/ }).first()).toBeVisible();
  });
});

test.describe('„Springen zu“ am Handy quer (844 × 390)', { tag: ['@mobile', '@handy', '@kalender'] }, () => {
  for (const place of [BOARD, WEEK, DAY]) {
    test(`${place.name}: Feld und Knöpfe links, Monat rechts, oben offen, ohne Bildlauf`, async ({ page }) => {
      await page.setViewportSize({ width: 844, height: 390 });
      await openAt(page, place);
      await expectTidy(page, place);
      const p = await parts(page);
      expect(p.panel.top).toBeGreaterThanOrEqual(0);
      expect(p.panel.bottom).toBeLessThanOrEqual(390);
      for (const part of [p.field, p.words, ...p.faces]) expect(part.right, 'left of the month').toBeLessThanOrEqual(p.grid.left);
      expect(p.grid.bottom, 'the whole month in the window').toBeLessThanOrEqual(p.panel.bottom);
      // heading, field and month begin at the top
      await expect(win(page).getByText('SPRINGEN ZU')).toHaveCount(1);
      await expect(win(page).getByText('SPRINGEN ZU')).toBeInViewport();
      expect(Math.abs(p.panel.left + p.panel.width / 2 - 422), 'in the middle').toBeLessThanOrEqual(1);
      for (const label of place.labels) await expectTouchZiel(buttons(page).filter({ hasText: label }), 44, { name: label });
      await expectTouchZiel(win(page).locator('[data-dpcell="2026-10-14"]'), 44, { name: '14. Oktober' });
      await expectTouchZiel(win(page).locator('[data-dpkw="2026-W42"]'), 44, { name: 'KW 42' });
      await expectTouchZiel(win(page).locator('[data-dpnext]'), 44, { name: 'Nächster Monat' });
      // typing folds the month away and back – the window keeps its width and place, the field its focus
      const before = await boxOf(win(page));
      await win(page).locator('[data-dpinput]').tap();
      await expect(win(page).locator('[role="grid"]')).toHaveCount(0);
      await expect(win(page).locator('[data-dpinput]')).toBeFocused();
      const typing = await boxOf(win(page));
      expect([typing.x, typing.width]).toEqual([before.x, before.width]);
    });
  }
});

test.describe('„Springen zu“ als Blatt ab 590 px', { tag: ['@mobile', '@handy', '@kalender'] }, () => {
  for (const [width, height] of [[590, 820], [744, 1133]] as const) {
    test(`${width} px: höchstens 420 px breit, in der Mitte, nichts rollt`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const place of [BOARD, WEEK]) {
        await openAt(page, place);
        await expectTidy(page, place);
        const b = await boxOf(win(page));
        expect(b.width).toBeLessThanOrEqual(420);
        expect(Math.abs(b.x + b.width / 2 - width / 2)).toBeLessThanOrEqual(0.5);
      }
    });
  }
});
