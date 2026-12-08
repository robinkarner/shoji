// The day's head opens its day (r14-kr3, E59; Auftrag runde14-1.0.2-teil-d Paket KR3, Abnahme (c); Robin N310 „ja“, N215-10; SA-K11):
// - desktop (mouse), ipad (820) and mobile (390, touch): in „3 Tage“ and „Woche“ a click or tap on „DI 6“ shows „Tag“ with that day,
//   in Zeitbereiche and in Stunden; in „Tag“ the head has no action;
// - a chosen place (ring and bar) is gone then and nothing was created; an open card closes;
// - a drag or a swipe on the head pages as before and opens nothing; the keyboard opens it too (Tab stop, Enter);
// - the way back: no element keeps the day view's width (R14-KR3-B2), no head stays lit (B1), the keyboard stands on „Tag“ (B4);
// - 44 px at the touch, the cell as large as before, the name „Dienstag, 6. Oktober öffnen“.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed.

import type { Locator, Page } from '@playwright/test';

import { kalenderModus, type KalenderModus } from './ansicht';
import { boxOf, centerOf, expect, gotoReady, mouseDrag, test, touchDrag } from './fixtures';
import { geist, geistRing } from './kalenderFlaeche';
import { CUR, freeBodyPoint, madeItems, SCENE, shownDays, titleKw } from './kalenderWoche';
import { expectTouchZiel } from './lesbarkeit';

type Span = 'Tag' | '3 Tage' | 'Woche';
const TUESDAY = '2026-10-06';

const span = (page: Page, name: Span): Locator => page.locator(SCENE).getByRole('button', { name, exact: true }).filter({ visible: true }).first();
/** The press layer of a day's head on the shown page. */
const head = (page: Page, date: string): Locator => page.locator(`${CUR} [data-dayopen="${date}"]`);
const heads = (page: Page): Locator => page.locator(`${CUR} [data-dayopen]`);
/** The cell of the date bar on the shown page that holds it. */
const cell = (page: Page, label: string): Locator => page.locator(CUR).first().locator(`> [aria-label="${label}"]`);

async function press(l: Locator): Promise<void> {
  if (test.info().project.use.hasTouch) await l.tap();
  else await l.click();
}

async function open(page: Page, view: Span, mode: KalenderModus = 'Zeitbereiche'): Promise<void> {
  await gotoReady(page, '/calendar');
  await kalenderModus(page, mode);
  await press(span(page, view));
  await expect(span(page, view)).toHaveAttribute('aria-pressed', 'true');
  await expect(heads(page)).toHaveCount(view === 'Tag' ? 0 : view === '3 Tage' ? 3 : 7);
}

/** „Tag“ with `day` („Di 6“) stands, its head has no action. */
async function expectDay(page: Page, day: string): Promise<void> {
  await expect.poll(() => shownDays(page), { message: 'the one day shown' }).toEqual([day]);
  await expect(span(page, 'Tag')).toHaveAttribute('aria-pressed', 'true');
  await expect(heads(page), 'no action in „Tag“').toHaveCount(0);
}

/** One of the three days from Fri 9 on (the anchor is today), all seven of KW 41 in the week. */
const PICK: Record<'3 Tage' | 'Woche', { date: string; day: string; name: string }> = {
  '3 Tage': { date: '2026-10-11', day: 'So 11', name: 'Sonntag, 11. Oktober öffnen' },
  Woche: { date: TUESDAY, day: 'Di 6', name: 'Dienstag, 6. Oktober öffnen' },
};

/** The shown page's blocks (title, width) wider than `px`. */
async function widerThan(page: Page, px: number): Promise<string[]> {
  const blocks = await page.locator(`${CUR} [data-itemid]`).evaluateAll((els) => els.map((el) => ({ title: (el as HTMLElement).innerText.slice(0, 16), w: el.getBoundingClientRect().width })));
  return blocks.filter((b) => b.w > px + 1).map((b) => `${b.title} ${Math.round(b.w)} px`);
}
/** A day's width on the shown page. */
const dayWidth = async (page: Page): Promise<number> => (await boxOf(page.locator(CUR).first().locator('> *').first())).width;

// R14-KR3-B2, G2: a block that stood in „Tag“ with a width of its own (from 468 px a section has one) kept it in „Woche“ and „3 Tage“ –
// cut at the day's edge, its check out of sight; by the switch it was so before r14-kr3
test.describe('Tageskopf: zurück auf mehrere Tage (R14-KR3-B2)', { tag: ['@desktop', '@ipad', '@mobile', '@kalender'] }, () => {
  for (const view of ['3 Tage', 'Woche'] as const) {
    for (const way of ['Kopf', 'Knopf „Tag“'] as const) {
      test(`über ${way} in „Tag“ und zurück auf „${view}“: kein Element ist breiter als sein Tag`, async ({ page }) => {
        await open(page, view);
        const day = await dayWidth(page);
        expect(await widerThan(page, day), 'before').toEqual([]);
        await press(way === 'Kopf' ? head(page, '2026-10-09') : span(page, 'Tag'));
        await expect(heads(page)).toHaveCount(0);
        // the counter-case: in „Tag“ they have the day view's width – one fills the row, two side by side near half of it each
        // (measured anew each time: at 820 the tray's bar opens beside the one day and narrows it)
        await expect.poll(async () => (await widerThan(page, Math.max(day, 0.45 * (await dayWidth(page))))).length, { message: 'wide in „Tag“' }).toBeGreaterThan(0);
        await press(span(page, view));
        await expect(heads(page)).toHaveCount(view === 'Woche' ? 7 : 3);
        await expect.poll(() => widerThan(page, day), { message: 'back: as wide as their day' }).toEqual([]);
        expect(await shownDays(page)).toContain('Fr 9');
      });
    }
  }
});

test.describe('Tageskopf öffnet den Tag (E59)', { tag: ['@desktop', '@ipad', '@mobile', '@kalender'] }, () => {
  for (const view of ['3 Tage', 'Woche'] as const) {
    for (const mode of ['Zeitbereiche', 'Stunden'] as const) {
      test(`${view}, ${mode}: ein Druck auf den Kopf zeigt „Tag“ mit diesem Tag`, async ({ page }) => {
        await open(page, view, mode);
        const { date, day, name } = PICK[view];
        const made = await madeItems(page).count();
        await expect(head(page, date)).toHaveAccessibleName(name);
        await press(head(page, date));
        await expectDay(page, day);
        expect(await titleKw(page), 'the title’s week').toBe(41);
        expect(await madeItems(page).count(), 'nothing made').toBe(made);
        // back as after any change of the span: the day’s week, or three days from it
        await press(span(page, view));
        await expect(heads(page)).toHaveCount(view === 'Woche' ? 7 : 3);
        expect(await shownDays(page)).toContain(day);
      });
    }
  }

  test('eine offene Wahl ist danach weg, nichts ist angelegt', async ({ page }) => {
    await open(page, '3 Tage');
    const made = await madeItems(page).count();
    const p = await freeBodyPoint(page, 160);
    if (test.info().project.use.hasTouch) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
    await expect(geistRing(page)).toHaveCount(1);
    await expect(geist(page)).toHaveCount(1);
    const { date, day } = PICK['3 Tage'];
    await press(head(page, date));
    await expectDay(page, day);
    await expect(geistRing(page)).toHaveCount(0);
    await expect(geist(page)).toHaveCount(0);
    expect(await madeItems(page).count(), 'nothing made').toBe(made);
  });

  test('der Kopf ist so groß wie vorher, der Druck füllt ihn ganz; heute sagt der Name es', async ({ page }) => {
    await open(page, 'Woche');
    const c = await boxOf(cell(page, 'Di 6'));
    const h = await boxOf(head(page, TUESDAY));
    expect(c.height, 'the head’s row').toBe(48);
    expect(Math.abs(h.height - c.height), 'as high as the cell').toBeLessThanOrEqual(1);
    expect(Math.abs(h.width - (c.width - 1)), 'as wide as the cell without its line').toBeLessThanOrEqual(1);
    await expect(head(page, '2026-10-09')).toHaveAccessibleName('Heute, Freitag, 9. Oktober öffnen');
    if (test.info().project.use.hasTouch) await expectTouchZiel(head(page, TUESDAY), 44, { name: 'Tageskopf „Di 6“' });
    // the neighbouring pages are no tab stops
    expect(await page.locator(`${SCENE} [data-calpage="near"] [data-dayopen][tabindex="0"]`).count()).toBe(0);
  });
});

test.describe('Tageskopf: Handy quer (E59)', { tag: ['@mobile', '@kalender'] }, () => {
  test('844 × 390: die eine Zeile von 32 px öffnet den Tag auch', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page, 'Woche');
    const grund = 'E59 „ohne Layoutänderung“: quer ist der Tageskopf eine Zeile von 32 px (r14-ka1); darüber die Kopfzeile, darunter die Fläche „Ganztägig“ mit eigenem Tipp';
    const box = await expectTouchZiel(head(page, TUESDAY), 44, { name: 'Tageskopf quer', ausnahme: { pruefung: 'ziel', grund } });
    expect(box.height, 'the low row as it was').toBe(32);
    expect(box.width, 'wide enough').toBeGreaterThanOrEqual(44);
    expect(box.hit, 'its middle is free').toBe(true);
    await press(head(page, TUESDAY));
    await expectDay(page, 'Di 6');
  });
});

test.describe('Tageskopf: Maus und Tastatur (E59)', { tag: ['@desktop', '@kalender'] }, () => {
  test('ein Zug am Kopf blättert die Woche wie bisher und öffnet nichts, auch zurück an seinen Anfang', async ({ page }) => {
    await open(page, 'Woche');
    const from = await centerOf(head(page, '2026-10-08'));
    await mouseDrag(page, from, { x: from.x - 300, y: from.y });
    await expect.poll(() => titleKw(page), { message: 'one week on' }).toBe(42);
    await expect(heads(page), 'still the week').toHaveCount(7);
    await page.waitForTimeout(700); // past the click the browser may still send (CREATE_CLICK_GUARD_MS)
    // 60 px to the left and back again: let go where it began
    const at = await centerOf(head(page, '2026-10-15'));
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    for (const dx of [-20, -60, -30, 0]) await page.mouse.move(at.x + dx, at.y, { steps: 4 });
    await page.waitForTimeout(200); // a lower bound: a release after a rest has no velocity (SWIPE_REST_MS)
    await page.mouse.up();
    await page.waitForTimeout(700);
    await expect(heads(page), 'no day opened').toHaveCount(7);
    expect(await titleKw(page)).toBe(42);
    // the drag's point does not count for a key pressed on the same head (tapPress pressedByKeys)
    await head(page, '2026-10-15').focus();
    await page.keyboard.press('Enter');
    await expectDay(page, 'Do 15');
  });

  test('mit der Tastatur: ein Tab-Halt, Enter öffnet; die Karte eines Blocks schließt dabei', async ({ page }) => {
    await open(page, 'Woche');
    await head(page, TUESDAY).focus();
    await page.keyboard.press('Enter');
    await expectDay(page, 'Di 6');
    // R14-KR3-B4: the head's press is gone – the focus stands on „Tag“, the next Tab on „3 Tage“ (it was lost to the whole page)
    await expect(span(page, 'Tag')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(span(page, '3 Tage')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(heads(page)).toHaveCount(3);
    // the space bar opens a day too
    await head(page, '2026-10-07').focus();
    await page.keyboard.press('Space');
    await expectDay(page, 'Mi 7');
    await expect(span(page, 'Tag')).toBeFocused();
    // a detail card open: the press closes it and opens the day
    await press(span(page, 'Woche'));
    await expect(heads(page)).toHaveCount(7);
    const block = page.locator(`${SCENE} [data-calpage="current"] [data-itemid]`).filter({ visible: true }).first();
    await block.click();
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(1);
    await page.keyboard.press('Escape'); // the title the click opened; the card may stay
    await press(head(page, '2026-10-11'));
    await expectDay(page, 'So 11');
    await expect(page.locator(`${SCENE} [data-detailcard]`)).toHaveCount(0);
  });

  test('beim Darüberfahren eine leise Fläche, in Ruhe keine; der Text bleibt, wo er ist', async ({ page }) => {
    await open(page, 'Woche');
    const face = head(page, TUESDAY).locator('> [data-focusface]');
    const tone = () => face.evaluate((el) => getComputedStyle(el).backgroundColor);
    await page.mouse.move(2, 2);
    expect(await tone(), 'nothing at rest').toBe('rgba(0, 0, 0, 0)');
    const text = cell(page, 'Di 6').getByText('6', { exact: true });
    const before = await boxOf(text);
    const p = await centerOf(head(page, TUESDAY));
    await page.mouse.move(p.x, p.y);
    await expect.poll(tone, { message: 'the quiet buttons’ face' }).not.toBe('rgba(0, 0, 0, 0)');
    expect(await boxOf(text)).toEqual(before);
    // the weekday stays readable on the face: a darker tone than at rest (muted reaches only 3.93:1 there)
    const weekday = (label: string) => cell(page, label).getByText(label.slice(0, 2).toUpperCase(), { exact: true }).evaluate((el) => getComputedStyle(el).color);
    await expect.poll(async () => (await weekday('Di 6')) !== (await weekday('Mi 7')), { message: 'the weekday under the pointer' }).toBe(true);
    await page.mouse.move(2, 2);
    await expect.poll(async () => (await weekday('Di 6')) === (await weekday('Mi 7')), { message: 'and as before without it' }).toBe(true);
  });

  // R14-KR3-B1: „Tag“ takes the pressed head's layer away, no pointer left it – its weekday stayed in the hover's tone in „Woche“
  for (const view of ['3 Tage', 'Woche'] as const) {
    test(`nach Klick und zurück auf „${view}“ ist der Kopf wie seine Nachbarn`, async ({ page }) => {
      await open(page, view);
      const { date, day } = PICK[view];
      const weekday = (label: string) => cell(page, label).getByText(label.slice(0, 2).toUpperCase(), { exact: true }).evaluate((el) => getComputedStyle(el).color);
      await head(page, date).click();
      await expectDay(page, day);
      await span(page, view).click();
      await expect(heads(page)).toHaveCount(view === 'Woche' ? 7 : 3);
      await page.mouse.move(2, 2);
      // „3 Tage“ starts at the day that was open: its neighbour is the day after
      expect(await weekday(day), 'the weekday’s tone').toBe(await weekday(view === 'Woche' ? 'Mi 7' : 'Mo 12'));
      expect(await head(page, date).locator('> [data-focusface]').evaluate((el) => getComputedStyle(el).backgroundColor), 'no face').toBe('rgba(0, 0, 0, 0)');
    });
  }
});

test.describe('Tageskopf: Wischen (E59)', { tag: ['@ipad', '@mobile', '@kalender'] }, () => {
  test('ein Wisch am Kopf blättert und öffnet nichts', async ({ page }) => {
    await open(page, 'Woche');
    const from = await centerOf(head(page, '2026-10-10'));
    const way = (await boxOf(page.locator(CUR).first())).width * 0.5;
    await touchDrag(page, from, { x: from.x - way, y: from.y }, { hold: false });
    await expect.poll(() => titleKw(page), { message: 'one week on' }).toBe(42);
    await page.waitForTimeout(700);
    await expect(heads(page), 'still the week').toHaveCount(7);
  });
});
