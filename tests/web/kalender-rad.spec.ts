// The sideways wheel pages the calendar (r14-kr1, E55; docs/runde13/n195/SPEZ-N195.md §9.4, §9.6 Nr. 1 „waagrechtes Rad“ and Nr. 10;
// Robin N195 „wenn man auf Stunden geht, funktioniert einfach das Kalenderwoche switchen nicht mehr“).
// Abnahme in Zahlen:
// - matrix: view {Zeitbereiche, Stunden} × tray {open, shut} × window {1440 × 900, 1229 × 584} – over the date bar, the all-day row
//   and the day body one step each way, the title, the shown days and the tray's count follow; Tag and 3 Tage by their own step;
// - one swipe is one step: ten events in 100 ms → one, the swing too, after a pause the next; 59 px none; turned back none;
// - untouched: the wheel up and down scrolls, Strg + wheel zooms the hours, over the tray (bar, drawer) the tray scrolls;
// - used up (defaultPrevented), `overscroll-behavior-x: none` – the browser does not go back in its history;
// - nothing pages during a drag, under a menu; a title open in the grid saves first; a chosen place is let go.
// Times of a swipe come with the events themselves (timeStamp), never from waiting.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed.

import type { Page } from '@playwright/test';

import { boxOf, centerOf, expect, gotoReady, type Point, test } from './fixtures';
import { anlegenAmOrt, geist } from './kalenderFlaeche';
import { bodyScrollTop, CUR, dateBarPoint, expectWeek, freeBodyPoint, HEAD, madeItems, SCENE, setup, shownDays, titleField, titleKw, WINDOWS } from './kalenderWoche';

const DESKTOP = WINDOWS[0];

/** A real wheel turn at `p` (Playwright, as the browser sends it), then quiet: the next one is a new swipe. */
async function rad(page: Page, p: Point, dx: number, dy = 0, key?: 'Shift' | 'Control'): Promise<void> {
  await page.mouse.move(p.x, p.y);
  if (key) await page.keyboard.down(key);
  await page.mouse.wheel(dx, dy);
  if (key) await page.keyboard.up(key);
  // a lower bound only: longer than the rule's pause of 120 ms
  await page.waitForTimeout(220);
}

interface WheelSent {
  dx: number;
  dy?: number;
  /** Milliseconds after the first event of the list. */
  at: number;
  shift?: boolean;
}

/** Wheel events at `p` whose times are given, sent in one go; for each whether the page used it up. `start` continues a list. */
async function radFolge(page: Page, p: Point, events: readonly WheelSent[], start = 100_000): Promise<boolean[]> {
  return page.evaluate(
    ({ x, y, list, from }) => {
      const el = document.elementFromPoint(x, y);
      if (!el) throw new Error('nothing there');
      return list.map((e) => {
        const ev = new WheelEvent('wheel', { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, deltaX: e.dx, deltaY: e.dy ?? 0, shiftKey: !!e.shift });
        Object.defineProperty(ev, 'timeStamp', { value: from + e.at });
        el.dispatchEvent(ev);
        return ev.defaultPrevented;
      });
    },
    { x: p.x, y: p.y, list: events as WheelSent[], from: start },
  );
}

/** A point of the all-day row, free of controls. */
async function allDayPoint(page: Page): Promise<Point> {
  const b = await boxOf(page.locator(`${SCENE} [data-alldayrow]`));
  const p = await dateBarPoint(page);
  return { x: p.x, y: b.y + b.height - 6 };
}

/** The scrolling list of the tray, and where it stands. */
async function trayScroll(page: Page): Promise<{ point: Point; top: number; room: number }> {
  return page.evaluate((scene) => {
    const chip = Array.from(document.querySelectorAll<HTMLElement>(`${scene} [data-calside] [data-itemid]`)).find((c) => c.getBoundingClientRect().width > 0);
    if (!chip) throw new Error('no chip in the tray');
    let s: HTMLElement | null = chip;
    while (s && !/(auto|scroll)/.test(getComputedStyle(s).overflowY)) s = s.parentElement;
    if (!s) throw new Error('no scrolling list in the tray');
    const r = s.getBoundingClientRect();
    return { point: { x: r.left + r.width / 2, y: r.top + r.height / 2 }, top: s.scrollTop, room: s.scrollHeight - s.clientHeight };
  }, SCENE);
}

/** Height of the hour grid (24 hours): the zoom changes it. */
async function gridHeight(page: Page): Promise<number> {
  return page.locator(CUR).last().evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n.scrollHeight;
    return -1;
  });
}

test.describe('Waagrechtes Rad: die Woche blättert überall (E55, SPEZ-N195 §9.6 Nr. 1)', { tag: ['@desktop', '@kalender'] }, () => {
  for (const view of ['Zeitbereiche', 'Stunden'] as const) {
    for (const tray of ['auf', 'zu'] as const) {
      for (const win of WINDOWS) {
        test(`${view}, Ablage ${tray}, ${win.name}: Datumsleiste, Ganztägig und Tageskörper`, async ({ page }) => {
          await setup(page, win, view, tray);
          const before = await madeItems(page).count();
          const url = page.url();
          await rad(page, await dateBarPoint(page), 120);
          await expectWeek(page, 42, 'Datumsleiste nach rechts');
          await rad(page, await dateBarPoint(page), -120);
          await expectWeek(page, 41, 'Datumsleiste nach links');
          await rad(page, await allDayPoint(page), -120);
          await expectWeek(page, 40, 'Ganztägig nach links');
          await rad(page, await allDayPoint(page), 120);
          await expectWeek(page, 41, 'Ganztägig nach rechts');
          const free = await freeBodyPoint(page);
          const top = await bodyScrollTop(page);
          await rad(page, free, 120);
          await expectWeek(page, 42, 'Tageskörper nach rechts');
          await rad(page, free, 120);
          await expectWeek(page, 43, 'Tageskörper noch einmal nach rechts');
          await rad(page, free, -120);
          await expectWeek(page, 42, 'Tageskörper nach links');
          expect(await bodyScrollTop(page), 'the hour in view stays').toBe(top);
          await expect(titleField(page)).toHaveCount(0);
          expect(await madeItems(page).count(), 'no item made').toBe(before);
          expect(page.url(), 'the browser stayed on the page').toBe(url);
          await page.keyboard.press('t');
          await expectWeek(page, 41, 'T');
        });
      }

      test(`${view}, Ablage ${tray}: in „Tag“ ein Tag, in „3 Tage“ drei Tage je Wisch`, async ({ page }) => {
        await setup(page, DESKTOP, view, tray);
        await page.locator(HEAD).getByRole('button', { name: 'Tag', exact: true }).click();
        await expect.poll(() => shownDays(page)).toEqual(['Fr 9']);
        await rad(page, await freeBodyPoint(page), 120);
        await expect.poll(() => shownDays(page)).toEqual(['Sa 10']);
        await rad(page, await dateBarPoint(page), -120);
        await expect.poll(() => shownDays(page)).toEqual(['Fr 9']);
        await page.locator(HEAD).getByRole('button', { name: '3 Tage', exact: true }).click();
        await expect.poll(() => shownDays(page)).toHaveLength(3);
        const three = await shownDays(page);
        await rad(page, await dateBarPoint(page), 120);
        await expect.poll(async () => (await shownDays(page)).join(' ')).not.toBe(three.join(' '));
        const next = await shownDays(page);
        expect(next).toHaveLength(3);
        expect(next.some((d) => three.includes(d)), 'three new days, none left over').toBe(false);
        await rad(page, await freeBodyPoint(page), -120);
        await expect.poll(() => shownDays(page)).toEqual(three);
      });
    }
  }

  test('die Seite gleitet wie bei ›, sie springt nicht', async ({ page }) => {
    await setup(page, DESKTOP, 'Zeitbereiche', 'zu');
    const p = await dateBarPoint(page);
    await page.mouse.move(p.x, p.y);
    const seen = page.locator(CUR).first().evaluate(
      (el) =>
        new Promise<number>((done) => {
          const track = el.parentElement!;
          const places = new Set<number>();
          const begin = performance.now();
          const frame = () => {
            places.add(Math.round(track.getBoundingClientRect().left));
            if (performance.now() - begin < 1200) requestAnimationFrame(frame);
            else done(places.size);
          };
          requestAnimationFrame(frame);
        }),
    );
    await page.mouse.wheel(120, 0);
    expect(await seen, 'places of the track on the way').toBeGreaterThan(4);
    await expectWeek(page, 42, 'am Ziel');
  });
});

test.describe('Waagrechtes Rad: ein Wisch ist ein Schritt (§9.6 Nr. 10)', { tag: ['@desktop', '@kalender'] }, () => {
  test('zehn Ereignisse in 100 ms sind genau ein Schritt, der Nachlauf gehört dazu; nach 200 ms Pause der nächste', async ({ page }) => {
    await setup(page, DESKTOP, 'Stunden', 'auf');
    const p = await freeBodyPoint(page);
    const burst = Array.from({ length: 10 }, (_, i) => ({ dx: 120, at: i * 10 }));
    const swing = Array.from({ length: 60 }, (_, i) => ({ dx: 30, at: 100 + i * 16 }));
    const used = await radFolge(page, p, [...burst, ...swing]);
    expect(used.every(Boolean), 'every event is used up, the swing too').toBe(true);
    await expectWeek(page, 42, 'ein Wisch');
    await page.waitForTimeout(400);
    await expectWeek(page, 42, 'der Nachlauf blättert nicht weiter');
    // 119 ms after the last event (the swing's last at 1044): still the same swipe; 200 ms after it: the next one
    await radFolge(page, p, [{ dx: 120, at: 1044 + 119 }]);
    await page.waitForTimeout(400);
    await expectWeek(page, 42, 'nach 119 ms: noch derselbe Wisch');
    await radFolge(page, p, [{ dx: 120, at: 1044 + 119 + 200 }]);
    await expectWeek(page, 43, 'nach 200 ms Pause');
  });

  test('59 px blättern nicht, 60 px blättern; kleine Ereignisse sammeln sich; umkehren fängt neu an', async ({ page }) => {
    await setup(page, DESKTOP, 'Zeitbereiche', 'auf');
    const p = await freeBodyPoint(page);
    await radFolge(page, p, [{ dx: 59, at: 0 }]);
    await radFolge(page, p, [{ dx: 50, at: 5000 }, { dx: -50, at: 5016 }]);
    await page.waitForTimeout(400);
    await expectWeek(page, 41, '59 px, dann hin und zurück');
    await radFolge(page, p, Array.from({ length: 6 }, (_, i) => ({ dx: 10, at: 10_000 + i * 16 })));
    await expectWeek(page, 42, 'sechsmal 10 px');
    await radFolge(page, p, [{ dx: -60, at: 20_000 }]);
    await expectWeek(page, 41, '60 px nach links');
  });

  test('Umschalt + Rad blättert, auch wenn der Browser den Weg senkrecht meldet', async ({ page }) => {
    await setup(page, DESKTOP, 'Stunden', 'zu');
    const p = await freeBodyPoint(page);
    const top = await bodyScrollTop(page);
    await rad(page, p, 0, 120, 'Shift');
    await expectWeek(page, 42, 'Umschalt + Rad nach unten');
    await rad(page, p, 0, -120, 'Shift');
    await expectWeek(page, 41, 'Umschalt + Rad nach oben');
    expect(await radFolge(page, p, [{ dx: 0, dy: 120, at: 0, shift: true }])).toEqual([true]);
    await expectWeek(page, 42, 'senkrecht gemeldet');
    expect(await bodyScrollTop(page), 'nothing scrolled').toBe(top);
  });
});

test.describe('Waagrechtes Rad: alles andere wie vorher (§9.4)', { tag: ['@desktop', '@kalender'] }, () => {
  test('das senkrechte Rad scrollt und blättert nicht; schräg zählt die größere Richtung', async ({ page }) => {
    await setup(page, DESKTOP, 'Stunden', 'auf');
    const p = await freeBodyPoint(page);
    const top = await bodyScrollTop(page);
    await rad(page, p, 0, 120);
    await expect.poll(() => bodyScrollTop(page), { message: 'the body scrolls' }).toBeGreaterThan(top);
    await rad(page, p, 80, 120);
    expect(await radFolge(page, p, [{ dx: 100, dy: 100, at: 0 }, { dx: 0, dy: 300, at: 16 }]), 'the browser keeps these').toEqual([false, false]);
    await page.waitForTimeout(300);
    await expectWeek(page, 41, 'senkrecht');
    await rad(page, p, 120, 80);
    await expectWeek(page, 42, 'mehr waagrecht als senkrecht');
  });

  test('Strg + Rad zoomt die Stunden und blättert nie', async ({ page }) => {
    await setup(page, DESKTOP, 'Stunden', 'auf');
    const p = await freeBodyPoint(page);
    const before = await gridHeight(page);
    await rad(page, p, 0, -120, 'Control');
    await expect.poll(() => gridHeight(page), { message: 'the hours grow' }).toBeGreaterThan(before);
    await rad(page, p, 240, 0, 'Control');
    await expectWeek(page, 41, 'Strg + waagrechtes Rad');
  });

  test('über der Ablage daneben scrollt die Ablage, nichts blättert', async ({ page }) => {
    await setup(page, DESKTOP, 'Zeitbereiche', 'auf');
    const tray = await trayScroll(page);
    expect(tray.room, 'the tray has something to scroll').toBeGreaterThan(40);
    await rad(page, tray.point, 240);
    await rad(page, tray.point, 0, 120, 'Shift');
    await expectWeek(page, 41, 'über der Ablage');
    await rad(page, tray.point, 0, 120);
    await expect.poll(async () => (await trayScroll(page)).top, { message: 'the tray scrolls' }).toBeGreaterThan(tray.top);
    await expectWeek(page, 41, 'über der Ablage, senkrecht');
  });

  test('über der Ablage als Schublade blättert nichts; daneben auf dem Raster schon', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await gotoReady(page, '/calendar');
    await page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen/ }).filter({ visible: true }).first().click();
    await expect(page.locator(`${SCENE} [data-drawerhead]`)).toBeVisible();
    await page.waitForTimeout(500);
    const days = await shownDays(page);
    await rad(page, (await trayScroll(page)).point, 240);
    expect(await shownDays(page), 'over the drawer').toEqual(days);
    await rad(page, await dateBarPoint(page, 0.85), 120);
    await expect.poll(async () => (await shownDays(page)).join(' '), { message: 'beside the drawer' }).not.toBe(days.join(' '));
  });

  test('der Browser blättert nicht in seinem Verlauf: Ereignis verbraucht, overscroll-behavior-x none', async ({ page }) => {
    await setup(page, DESKTOP, 'Stunden', 'auf');
    const free = await freeBodyPoint(page);
    for (const [name, p] of [['Datumsleiste', await dateBarPoint(page)], ['Ganztägig', await allDayPoint(page)], ['Tageskörper', free]] as const) {
      expect(await radFolge(page, p, [{ dx: -20, at: 0 }, { dx: 20, at: 10 }]), name).toEqual([true, true]);
    }
    const kept = await page.locator(CUR).evaluateAll((pages) =>
      pages.map((el) => {
        // a scroll container the page lies in (the date bar's clip, the all-day row's, the body's scroll area) – Sammelrunde Los
        // 1.0.2-D (R14-KR1-B1): only an element that clips holds the swipe, so one with overflow „visible“ does not count
        for (let n: Element | null = el.parentElement; n; n = n.parentElement) {
          const s = getComputedStyle(n);
          if (s.overflowX !== 'visible' && s.overscrollBehaviorX === 'none') return true;
        }
        return false;
      }),
    );
    expect(kept.length).toBeGreaterThanOrEqual(3);
    expect(kept.every(Boolean)).toBe(true);
    const scroller = await page.locator(CUR).last().evaluate((el) => {
      for (let n: Element | null = el; n; n = n.parentElement) if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return getComputedStyle(n).overscrollBehaviorX;
      return '';
    });
    expect(scroller, 'the day body`s scroll area').toBe('none');
    await expectWeek(page, 41, 'nichts geblättert');
  });
});

test.describe('Waagrechtes Rad: neben laufender Arbeit', { tag: ['@desktop', '@kalender'] }, () => {
  test('während ein Element gezogen wird und während die Seite an der Maus hängt, blättert es nicht', async ({ page }) => {
    await setup(page, DESKTOP, 'Zeitbereiche', 'auf');
    const chip = await centerOf(page.locator(`${SCENE} [data-calside] [data-itemid]`).filter({ visible: true }).first());
    // the middle of the body: at its edges a dragged item pages by resting (the day edges)
    const middle = { x: (await dateBarPoint(page, 0.5)).x, y: (await freeBodyPoint(page)).y };
    await page.mouse.move(chip.x, chip.y);
    await page.mouse.down();
    await page.mouse.move(chip.x + 30, chip.y + 4, { steps: 4 });
    await page.mouse.move(middle.x, middle.y, { steps: 8 });
    await page.waitForTimeout(300);
    expect(await titleKw(page), 'the drag alone pages nothing here').toBe(41);
    await page.mouse.wheel(240, 0);
    await page.waitForTimeout(300);
    expect(await titleKw(page), 'while an item is dragged').toBe(41);
    // Esc first springs the item home, only then the button is let go (both at once: the release may win and drop it)
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    await page.mouse.up();
    await expectWeek(page, 41, 'nach dem abgebrochenen Zug');
    // the page under the mouse (§9.1): pressed and moved, not let go
    const bar = await dateBarPoint(page);
    await page.mouse.move(bar.x, bar.y);
    await page.mouse.down();
    await page.mouse.move(bar.x - 30, bar.y, { steps: 6 });
    await page.mouse.wheel(240, 0);
    await page.waitForTimeout(300);
    expect(await titleKw(page), 'while the page is dragged').toBe(41);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(500);
    await rad(page, await dateBarPoint(page), 120);
    await expectWeek(page, 42, 'danach wieder');
  });

  test('unter einem offenen Menü blättert es nicht', async ({ page }) => {
    await setup(page, DESKTOP, 'Zeitbereiche', 'auf');
    const p = await dateBarPoint(page);
    await page.locator(SCENE).getByRole('button', { name: /^Woche der Ablage: / }).first().click();
    const menu = page.getByRole('menu', { name: 'Ablage zeigt' });
    await expect(menu).toBeVisible();
    await rad(page, p, 240);
    expect(await titleKw(page)).toBe(41);
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await rad(page, p, 120);
    await expectWeek(page, 42, 'Menü zu');
  });

  test('ein offener Titel wird gespeichert, dann blättert die Seite; eine gewählte Stelle geht zu, nichts entsteht', async ({ page }) => {
    await setup(page, DESKTOP, 'Stunden', 'zu');
    await anlegenAmOrt(page, await freeBodyPoint(page));
    await expect(titleField(page)).toBeFocused();
    await page.keyboard.type('Radprobe');
    // past the field's opening guard (a blur right after the opening press is the press's rest, InlineTitle OPEN_GUARD_MS)
    await page.waitForTimeout(600);
    await rad(page, await dateBarPoint(page), 120);
    await expect.poll(() => titleKw(page)).toBe(42);
    await expect(titleField(page), 'the title is left').toHaveCount(0);
    await rad(page, await dateBarPoint(page), -120);
    await expect.poll(() => titleKw(page)).toBe(41);
    await expect(page.locator(`${CUR} [data-itemid][aria-label^="Radprobe"]`).first(), 'and saved').toBeVisible();
    // the place chosen by a click on the free area
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const free = await freeBodyPoint(page, 200);
    await page.mouse.click(free.x, free.y);
    await expect(geist(page)).toHaveCount(1);
    await rad(page, await dateBarPoint(page), 120);
    await expect.poll(() => titleKw(page)).toBe(42);
    await expect(geist(page)).toHaveCount(0);
    expect(await madeItems(page).count()).toBe(0);
  });
});
