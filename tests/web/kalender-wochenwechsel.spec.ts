// Wochenwechsel im Kalender (r13-gk5; Robin N195, 2026-11-14: „wenn man auf Stunden geht, funktioniert einfach das
// Kalenderwoche switchen nicht mehr … Und es soll bitte auch funktionieren, dass man mit Maus ziehen in die nächste Woche kommt“;
// N198 Reihenfolge; docs/runde13/n195/SPEZ-N195.md §9, §11 N1, N9, N10; Auftrag runde13-release-1.0, Paket GK5 Anf. 7 und 8).
// Abnahme in Zahlen:
// - Matrix (desktop): view {Zeitbereiche, Stunden} × tray {open, shut} × window {1440 × 900, 1229 × 584} × way {›, ‹, → ←,
//   „Aktuelle KW“ and T, the title's jump, dragging the date bar, dragging the grid} = 56 cases; each checks the title's KW, the
//   days of `data-calpage="current"` and the tray's count of that week;
// - focus (Anf. 7): in „Stunden“ ← → page after a click on „Stunden“, after a click into the grid (a new item, its title ended by
//   Enter, Esc or a click beside – while the title writes, ← → move its cursor), after the head's buttons, the tray's week menu, a
//   click on a block and scrolling; and in a 600 × 800 mouse window (K11: ‹ │ ▣ │ › in the head);
// - one week control (N1): one toolbar „Navigation“ in `[data-calhead]`, none of its buttons in the tray (bar, row);
// - dragging with the mouse (§9.6 Nr. 3 to 9): no collision with creating, blocks, the tray, Esc, the right button; 0 items made
//   by accident; Nr. 11 the touch swipe as before (ipad).
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed.

import type { Page } from '@playwright/test';

import { kalenderModus } from './ansicht';
import { boxOf, centerOf, expect, gotoReady, type Point, test, touchDrag } from './fixtures';
import { anlegenAmOrt } from './kalenderFlaeche';
// r14-kr1: the helpers of the week in view are shared with kalender-rad.spec.ts (the way „waagrechtes Rad“ of the same matrix)
import { bodyScrollTop, CUR, dateBarPoint, expectWeek, freeBodyPoint, HEAD, madeItems, SCENE, setup, shownDays, titleField, titleKw, TRAY_COUNT, trayCount, WEEK_DAYS, WINDOWS } from './kalenderWoche';

/** The week control (role toolbar „Navigation“) wherever it stands, and one of its buttons. */
const navButton = (page: Page, name: string) => page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).filter({ visible: true }).first().getByRole('button', { name, exact: true });

/** A mouse drag: press, `steps` moves of 16 ms to `to`, optionally rest `restMs`, release. */
async function drag(page: Page, from: Point, to: Point, opts: { steps?: number; restMs?: number; button?: 'left' | 'right'; beforeUp?: () => Promise<void> } = {}): Promise<void> {
  const steps = opts.steps ?? 16;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: opts.button ?? 'left' });
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await page.waitForTimeout(16);
  }
  if (opts.restMs) await page.waitForTimeout(opts.restMs);
  if (opts.beforeUp) await opts.beforeUp();
  await page.mouse.up({ button: opts.button ?? 'left' });
}

/** The title's jump to a week of the picker. */
async function jumpTo(page: Page, week: string): Promise<void> {
  await page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / }).first().click();
  const picker = page.locator('[data-datepicker]');
  await expect(picker).toBeVisible();
  await picker.locator(`[data-dpkw="${week}"]`).click();
}

type Weg = '›' | '‹' | '→ ←' | '„Aktuelle KW“ und T' | 'Sprung am Titel' | 'Ziehen Datumsleiste' | 'Ziehen Raster';
const WEGE: readonly Weg[] = ['›', '‹', '→ ←', '„Aktuelle KW“ und T', 'Sprung am Titel', 'Ziehen Datumsleiste', 'Ziehen Raster'];

/** Goes each way and checks every week it reaches. */
async function gehe(page: Page, weg: Weg): Promise<void> {
  switch (weg) {
    case '›':
      await navButton(page, 'Woche vor').click();
      return expectWeek(page, 42, '›');
    case '‹':
      await navButton(page, 'Woche zurück').click();
      return expectWeek(page, 40, '‹');
    case '→ ←':
      await page.keyboard.press('ArrowRight');
      await expectWeek(page, 42, '→');
      await page.keyboard.press('ArrowLeft');
      return expectWeek(page, 41, '←');
    case '„Aktuelle KW“ und T':
      await navButton(page, 'Woche vor').click();
      await navButton(page, 'Woche vor').click();
      await expectWeek(page, 43, '› ›');
      await navButton(page, 'Zur aktuellen KW').click();
      await expectWeek(page, 41, '„Aktuelle KW“');
      await navButton(page, 'Woche vor').click();
      await expectWeek(page, 42, '›');
      await page.keyboard.press('t');
      return expectWeek(page, 41, 'T');
    case 'Sprung am Titel':
      await jumpTo(page, '2026-W43');
      return expectWeek(page, 43, 'Sprung am Titel');
    case 'Ziehen Datumsleiste': {
      const before = await madeItems(page).count();
      const at = await dateBarPoint(page);
      await drag(page, at, { x: at.x - 200, y: at.y + 3 });
      await expectWeek(page, 42, 'Datumsleiste nach links');
      const back = await dateBarPoint(page, 0.3);
      await drag(page, back, { x: back.x + 200, y: back.y });
      await expectWeek(page, 41, 'Datumsleiste nach rechts');
      await page.waitForTimeout(300);
      await expect(titleField(page), 'nothing writes').toHaveCount(0);
      expect(await madeItems(page).count(), 'no item made').toBe(before);
      return;
    }
    case 'Ziehen Raster': {
      const before = await madeItems(page).count();
      const at = await freeBodyPoint(page);
      await drag(page, at, { x: at.x - 200, y: at.y + 2 });
      await expectWeek(page, 42, 'Raster nach links');
      await page.waitForTimeout(300);
      await expect(titleField(page), 'the click after the drag is swallowed').toHaveCount(0);
      expect(await madeItems(page).count(), 'no item made').toBe(before);
      return;
    }
  }
}

test.describe('Wochenwechsel: Matrix über Ansicht, Ablage, Fenster und Weg (N9, SPEZ-N195 §9.6 Nr. 1)', { tag: ['@desktop', '@kalender'] }, () => {
  for (const view of ['Zeitbereiche', 'Stunden'] as const) {
    for (const tray of ['auf', 'zu'] as const) {
      for (const win of WINDOWS) {
        for (const weg of WEGE) {
          test(`${view}, Ablage ${tray}, ${win.name}: ${weg}`, async ({ page }) => {
            await setup(page, win, view, tray);
            await gehe(page, weg);
          });
        }
      }
    }
  }
});

test.describe('Wochenwechsel in Stunden: Fokus nach jedem Weg (Anf. 7, SPEZ-N195 §9.6 Nr. 2)', { tag: ['@desktop', '@kalender'] }, () => {
  for (const win of WINDOWS) {
    test(`${win.name}: nach Klick auf „Stunden“ blättern ← und →`, async ({ page }) => {
      await page.setViewportSize({ width: win.width, height: win.height });
      await gotoReady(page, '/calendar');
      await kalenderModus(page, 'Stunden');
      await page.keyboard.press('ArrowRight');
      await expectWeek(page, 42, '→');
      await page.keyboard.press('ArrowLeft');
      await expectWeek(page, 41, '←');
    });

    for (const ende of ['Enter', 'Esc', 'Klick daneben'] as const) {
      test(`${win.name}: Klick ins Stundenraster legt an, im Titel bewegen ← → den Cursor; nach ${ende} blättern sie sofort`, async ({ page }) => {
        await setup(page, win, 'Stunden', 'auf');
        const at = await freeBodyPoint(page);
        // r14-al2 (E51; L-78 with N283): the click chooses the place, „Termin“ creates
        await anlegenAmOrt(page, at);
        await expect(titleField(page)).toBeFocused();
        await page.keyboard.type('Probe');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.type('x');
        await expect(titleField(page), 'the arrows moved the cursor in the field').toHaveValue('Proxbe');
        expect(await titleKw(page), 'the arrows did not page while the title writes').toBe(41);
        await page.keyboard.press('ArrowRight');
        expect(await titleKw(page)).toBe(41);
        if (ende === 'Enter') await page.keyboard.press('Enter');
        else if (ende === 'Esc') await page.keyboard.press('Escape');
        else {
          // past the field's opening guard (a blur right after the opening press is the press's rest, InlineTitle OPEN_GUARD_MS)
          await page.waitForTimeout(600);
          // a click beside: the head's free room (no control there)
          const head = await boxOf(page.locator(HEAD));
          const title = await boxOf(page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / }).first());
          await page.mouse.click(title.x + title.width + 6, head.y + head.height / 2);
        }
        await expect(titleField(page)).toHaveCount(0);
        await page.keyboard.press('ArrowRight');
        await expectWeek(page, 42, `→ nach ${ende}`);
        await page.keyboard.press('ArrowLeft');
        await expectWeek(page, 41, `← nach ${ende}`);
      });
    }

    test(`${win.name}: nach den Knöpfen des Kopfs, dem Titel und einem Kasterl blättern ← und →`, async ({ page }) => {
      await setup(page, win, 'Stunden', 'auf');
      await page.locator(HEAD).getByRole('button', { name: '3 Tage', exact: true }).click();
      await page.locator(HEAD).getByRole('button', { name: 'Woche', exact: true }).click();
      await page.keyboard.press('ArrowRight');
      await expectWeek(page, 42, '→ nach „Woche“');
      await navButton(page, 'Woche zurück').click();
      await expectWeek(page, 41, '‹');
      await page.keyboard.press('ArrowRight');
      await expectWeek(page, 42, '→ nach ‹');
      await page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / }).first().click();
      await expect(page.locator('[data-datepicker]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-datepicker]')).toHaveCount(0);
      await page.keyboard.press('ArrowLeft');
      await expectWeek(page, 41, '← nach dem Titel');
      // a block of the shown page: a click selects it (focus on the block), the arrows still page
      const block = page.locator(CUR).locator('[data-itemid]').filter({ visible: true }).first();
      if ((await block.count()) > 0) {
        const c = await centerOf(block);
        if (c.y > 0 && c.y < (page.viewportSize()!.height - 10)) {
          await page.mouse.click(c.x, c.y);
          await page.keyboard.press('Escape');
          await page.keyboard.press('ArrowRight');
          await expectWeek(page, 42, '→ nach einem Kasterl');
        }
      }
    });

    test(`${win.name}: nach der Wochenwahl der Ablage und nach Scrollen blättern ← und →`, async ({ page }) => {
      await setup(page, win, 'Stunden', 'auf');
      await page.locator(SCENE).getByRole('button', { name: /^Woche der Ablage: / }).first().click();
      const menu = page.getByRole('menu', { name: 'Ablage zeigt' });
      await expect(menu).toBeVisible();
      await menu.getByRole('menuitemradio', { name: 'Ablage: Vorwoche' }).click();
      await expect(menu).toHaveCount(0);
      expect(await titleKw(page), 'the week of the tray does not page the calendar').toBe(41);
      await expect.poll(() => trayCount(page)).toBe(TRAY_COUNT[40]);
      await page.keyboard.press('ArrowRight');
      await expectWeek(page, 42, '→ nach der Wochenwahl (die Ablage wieder auf der gezeigten Woche)');
      const at = await freeBodyPoint(page);
      await page.mouse.move(at.x, at.y);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(300);
      await page.keyboard.press('ArrowLeft');
      await expectWeek(page, 41, '← nach Scrollen');
    });
  }
});

test.describe('Wochenwechsel: genau einer, im Kalenderkopf (N1, N3)', { tag: ['@desktop', '@kalender'] }, () => {
  for (const win of [...WINDOWS, { name: '600 × 800', width: 600, height: 800 }]) {
    for (const view of ['Zeitbereiche', 'Stunden'] as const) {
      for (const tray of ['auf', 'zu'] as const) {
        test(`${win.name}, ${view}, Ablage ${tray}: eine Werkzeugleiste „Navigation“ im Kopf, keine in der Ablage; im Kopf kein Text der Ablage`, async ({ page }) => {
          await setup(page, win, view, tray);
          await expect(page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' })).toHaveCount(1);
          await expect(page.locator(HEAD).getByRole('toolbar', { name: 'Navigation' })).toHaveCount(1);
          const inTray = page.locator(`${SCENE} [data-calside], ${SCENE} [data-calsidehead], ${SCENE} [data-caltray]:not([data-calhead])`).getByRole('button', { name: / (zurück|vor)$|^Zur aktuellen KW$/ });
          await expect(inTray).toHaveCount(0);
          // the calendar's head right of the bar's head cell (SPEZ-N195 N3): the handle carries only its symbol and count
          const text = await page.locator(HEAD).evaluate((el) => {
            const copy = el.cloneNode(true) as HTMLElement;
            copy.querySelectorAll('[data-calsidehead]').forEach((n) => n.remove());
            return copy.textContent ?? '';
          });
          expect(text, 'no tray text in the head').not.toMatch(/Ablage|offen|Vorwoche|Folgewoche/);
        });
      }
    }
  }
});

test.describe('Wochenwechsel: 600 × 800 mit der Maus (K11)', { tag: ['@desktop', '@kalender'] }, () => {
  for (const view of ['Zeitbereiche', 'Stunden'] as const) {
    test(`${view}: ‹ │ ▣ │ › im Kopf statt „Heute“; ›, ‹, → ←, Titel und Ziehen blättern`, async ({ page }) => {
      await setup(page, { width: 600, height: 800 }, view, 'auf');
      const toolbar = page.locator(HEAD).getByRole('toolbar', { name: 'Navigation' });
      await expect(toolbar).toBeVisible();
      await page.locator(HEAD).getByRole('button', { name: '3 Tage', exact: true }).click();
      const first = async () => (await shownDays(page))[0];
      const start = await first();
      const moved = async (what: string) => expect.poll(first, { message: what }).not.toBe(start);
      const back = async (what: string) => expect.poll(first, { message: what }).toBe(start);
      await toolbar.getByRole('button', { name: '3 Tage vor', exact: true }).click();
      await moved('›');
      await toolbar.getByRole('button', { name: '3 Tage zurück', exact: true }).click();
      await back('‹');
      await page.keyboard.press('ArrowRight');
      await moved('→');
      await page.keyboard.press('ArrowLeft');
      await back('←');
      const bar = await dateBarPoint(page);
      await drag(page, bar, { x: bar.x - 200, y: bar.y });
      await moved('Datumsleiste');
      // r14-gf17 (GF17 requirement 7, K16): in „3 Tage“ the jump is „Heute“ (name „Zu heute“)
      await toolbar.getByRole('button', { name: 'Zu heute', exact: true }).click();
      await back('„Heute“');
      await jumpTo(page, '2026-W43');
      await expect.poll(() => titleKw(page)).toBe(43);
    });
  }
});

test.describe('Ziehen mit der Maus: kein Zusammenstoß (SPEZ-N195 §9.6 Nr. 3 bis 9, N10)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Nr. 3: senkrechter Zug von 60 px legt eine Spanne an und blättert nicht; waagrechter Zug von 200 px blättert und legt nichts an', async ({ page }) => {
    await setup(page, WINDOWS[0], 'Stunden', 'auf');
    const at = await freeBodyPoint(page, 120);
    await drag(page, at, { x: at.x, y: at.y + 60 });
    await expect(titleField(page), 'the span writes its title').toBeFocused();
    expect(await titleKw(page)).toBe(41);
    await page.keyboard.press('Escape');
    await expect(titleField(page)).toHaveCount(0);
    const before = await madeItems(page).count();
    const at2 = await freeBodyPoint(page, 120);
    await drag(page, at2, { x: at2.x - 200, y: at2.y });
    await expectWeek(page, 42, 'waagrecht 200 px');
    await page.waitForTimeout(300);
    await expect(titleField(page)).toHaveCount(0);
    expect(await madeItems(page).count()).toBe(before);
  });

  test('Nr. 4: 45° im Tageskörper gewinnt das Aufziehen, an der Datumsleiste das Blättern; nie beides', async ({ page }) => {
    await setup(page, WINDOWS[0], 'Stunden', 'auf');
    const at = await freeBodyPoint(page, 160);
    await drag(page, at, { x: at.x - 80, y: at.y + 80 });
    await expect(titleField(page), 'the body: creating wins').toBeFocused();
    expect(await titleKw(page), 'and it did not page').toBe(41);
    await page.keyboard.press('Escape');
    const before = await madeItems(page).count();
    const bar = await dateBarPoint(page);
    await drag(page, bar, { x: bar.x - 150, y: bar.y + 150 });
    await expectWeek(page, 42, 'the date bar: paging wins');
    await page.waitForTimeout(300);
    await expect(titleField(page)).toHaveCount(0);
    expect(await madeItems(page).count()).toBe(before);
  });

  // R13-GK5-B5 (L-42): Nr. 5 in two. The way back holds under any load: the waits are the least spacing of the moves and the least
  // rest before the release – a busy page only stretches them, which keeps the drag slow and resting (no velocity, 60 px under
  // the 120 px). The quick 80 px needs the release within SWIPE_REST_MS of the last move and over 300 px/s – an upper bound of time
  // that load can break, hence @timing (measurement runs only).
  test('Nr. 5: 60 px langsam und in Ruhe losgelassen federt zurück (KW gleich, nichts angelegt)', async ({ page }) => {
    await setup(page, WINDOWS[0], 'Zeitbereiche', 'auf');
    const before = await madeItems(page).count();
    // where the shown page rests (its date bar's left edge): after each drag it springs back onto it
    const rest = Math.round((await boxOf(page.locator(CUR).first())).x);
    const pageX = async () => Math.round((await boxOf(page.locator(CUR).first())).x);
    const bar = await dateBarPoint(page);
    await drag(page, bar, { x: bar.x - 60, y: bar.y }, { steps: 20, restMs: 250 });
    await expect.poll(pageX, { message: 'the date bar sprang back' }).toBe(rest);
    await expectWeek(page, 41, '60 px in Ruhe');
    const at = await freeBodyPoint(page);
    await drag(page, at, { x: at.x - 60, y: at.y }, { steps: 20, restMs: 250 });
    await expect.poll(pageX, { message: 'the grid sprang back' }).toBe(rest);
    await expectWeek(page, 41, '60 px in Ruhe im Raster');
    expect(await madeItems(page).count()).toBe(before);
  });

  test('Nr. 5: 80 px schnell (über 300 px/s) blättert', { tag: '@timing' }, async ({ page }) => {
    await setup(page, WINDOWS[0], 'Zeitbereiche', 'auf');
    const before = await madeItems(page).count();
    const bar = await dateBarPoint(page);
    await drag(page, bar, { x: bar.x - 80, y: bar.y }, { steps: 3 });
    await expectWeek(page, 42, '80 px schnell');
    expect(await madeItems(page).count()).toBe(before);
  });

  // R13-GK5-B2 (SPEZ-N195 §9.1, Handtest H-122 „über der Datumsleiste zeigt der Zeiger die Hand“): `grab` at rest over the date
  // bar, nowhere else; `grabbing` over the whole window while the page is dragged
  test('§9.1: über der Datumsleiste in Ruhe die offene Hand, über Achse, „Ganztägig“ und Raster nicht; beim Ziehen überall die greifende', async ({ page }) => {
    await setup(page, WINDOWS[0], 'Stunden', 'auf');
    const cursorAt = (p: Point) => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)!).cursor, p);
    const bar = await dateBarPoint(page);
    expect(await cursorAt(bar), 'the date bar').toBe('grab');
    expect(await cursorAt(await dateBarPoint(page, 0.05)), 'the date bar near Monday').toBe('grab');
    const axis = await boxOf(page.locator(CUR).first());
    expect(await cursorAt({ x: axis.x - 20, y: bar.y }), 'the axis cell left of the date bar').not.toMatch(/grab/);
    const allDay = await boxOf(page.locator(CUR).nth(1));
    expect(await cursorAt({ x: bar.x, y: allDay.y + 3 }), '„Ganztägig“ (SPEZ: otherwise unchanged)').not.toMatch(/grab/);
    expect(await cursorAt(await freeBodyPoint(page)), 'the free grid').not.toMatch(/grab/);
    await page.mouse.move(bar.x, bar.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(bar.x - i * 10, bar.y);
    const body = await freeBodyPoint(page);
    expect(await cursorAt(body), 'while the page is dragged: the whole window').toBe('grabbing');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expectWeek(page, 41, 'Esc');
    expect(await cursorAt(bar), 'after the drag: at rest again').toBe('grab');
  });

  test('Nr. 6: ein Zug, der auf einem Kasterl beginnt, zieht das Kasterl; die Woche bleibt', async ({ page }) => {
    await setup(page, WINDOWS[0], 'Zeitbereiche', 'auf');
    const block = page.locator(CUR).last().locator('[data-itemid]').filter({ visible: true });
    const pageBox = await boxOf(page.locator(CUR).last());
    let start: Point | undefined;
    let id = '';
    for (let i = 0; i < (await block.count()) && !start; i++) {
      const c = await centerOf(block.nth(i));
      if (c.x > pageBox.x + pageBox.width * 0.45 && c.y > Math.max(pageBox.y, 260) && c.y < page.viewportSize()!.height - 40) {
        start = c;
        id = (await block.nth(i).getAttribute('data-itemid')) ?? '';
      }
    }
    expect(start, 'a block in the right half').toBeDefined();
    await drag(page, start!, { x: start!.x - 200, y: start!.y });
    await page.waitForTimeout(700);
    await expectWeek(page, 41, 'a block drag');
    const moved = await centerOf(page.locator(CUR).last().locator(`[data-itemid="${id}"]`).first());
    expect(Math.abs(moved.x - start!.x), 'the block went to another day (it dragged, the page did not)').toBeGreaterThan(100);
  });

  test('Nr. 7: Esc während des Zugs lässt die KW; die rechte Taste blättert nicht', async ({ page }) => {
    await setup(page, WINDOWS[0], 'Stunden', 'auf');
    const bar = await dateBarPoint(page);
    await drag(page, bar, { x: bar.x - 200, y: bar.y }, { beforeUp: () => page.keyboard.press('Escape') });
    await page.waitForTimeout(500);
    await expectWeek(page, 41, 'Esc');
    await drag(page, bar, { x: bar.x - 200, y: bar.y }, { button: 'right' });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await expectWeek(page, 41, 'rechte Taste');
  });

  test('Nr. 8: nach dem Zug ist nichts markiert; in Stunden bleibt scrollTop', async ({ page }) => {
    await setup(page, WINDOWS[0], 'Stunden', 'auf');
    const top = await bodyScrollTop(page);
    const at = await freeBodyPoint(page);
    await drag(page, at, { x: at.x - 200, y: at.y + 4 });
    await expectWeek(page, 42, 'Raster');
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? ''), 'nothing selected').toBe('');
    expect(await bodyScrollTop(page), 'scrollTop unchanged').toBe(top);
    const bar = await dateBarPoint(page);
    await drag(page, bar, { x: bar.x + 200, y: bar.y });
    await expectWeek(page, 41, 'Datumsleiste');
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe('');
  });

  for (const win of WINDOWS) {
    test(`Nr. 9: ein Zug in der Ablage (${win.name === '1440 × 900' ? 'Leiste' : 'Zeile'}) blättert nie`, async ({ page }) => {
      await setup(page, win, 'Zeitbereiche', 'auf');
      const tray = page.locator(`${SCENE} [data-calside="open"], ${SCENE} [data-caltray="open"]`).first();
      await expect(tray).toBeVisible();
      const b = await boxOf(tray);
      // a free spot of the tray's head (right of its count) and a chip
      const free = { x: b.x + Math.min(b.width - 60, 200), y: b.y + 30 };
      await drag(page, free, { x: free.x - 150, y: free.y });
      await page.waitForTimeout(400);
      await expectWeek(page, 41, 'free spot of the tray');
      const chip = tray.locator('[data-itemid]').filter({ visible: true }).first();
      if ((await chip.count()) > 0) {
        const c = await centerOf(chip);
        await drag(page, c, { x: c.x + 120, y: c.y + 10 }, { beforeUp: () => page.keyboard.press('Escape') });
        await page.waitForTimeout(500);
        await expectWeek(page, 41, 'a chip');
      }
    });
  }
});

test.describe('Wischen am Touch unverändert (SPEZ-N195 §9.6 Nr. 11)', { tag: ['@ipad', '@kalender'] }, () => {
  test('820 Touch: Wischen über die Datumsleiste und den Tageskörper blättert wie vorher', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const bar = await dateBarPoint(page, 0.75);
    const w = (await boxOf(page.locator(CUR).first())).width;
    await touchDrag(page, bar, { x: bar.x - w * 0.45, y: bar.y }, { steps: 12 });
    await expect.poll(() => titleKw(page)).toBe(42);
    await expect.poll(() => shownDays(page)).toEqual(WEEK_DAYS[42]);
    const body = await boxOf(page.locator(CUR).last());
    const at = { x: body.x + body.width * 0.25, y: body.y + Math.min(200, body.height / 2) };
    await touchDrag(page, at, { x: at.x + w * 0.45, y: at.y }, { steps: 12 });
    await expect.poll(() => titleKw(page)).toBe(41);
    await expect.poll(() => shownDays(page)).toEqual(WEEK_DAYS[41]);
  });
});
