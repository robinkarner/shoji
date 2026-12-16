// The week in view of the calendar for the specs (from kalender-wochenwechsel.spec.ts, r13-gk5; shared since r14-kr1): what the title,
// the shown page and the tray say, opening the calendar in a window and view, points of the date bar and the free day body.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed.

import type { Page } from '@playwright/test';

import { kalenderModus, type KalenderModus } from './ansicht';
import { boxOf, expect, gotoReady, type Point } from './fixtures';

export const SCENE = '[data-tabscene="active"]';
export const CUR = `${SCENE} [data-calpage="current"]`;
export const HEAD = `${SCENE} [data-calhead]`;

/** The days of a week as the date bar names them (KW 40 to 43 of 2026). */
export const WEEK_DAYS: Record<number, string[]> = {
  40: ['Mo 28', 'Di 29', 'Mi 30', 'Do 1', 'Fr 2', 'Sa 3', 'So 4'],
  41: ['Mo 5', 'Di 6', 'Mi 7', 'Do 8', 'Fr 9', 'Sa 10', 'So 11'],
  42: ['Mo 12', 'Di 13', 'Mi 14', 'Do 15', 'Fr 16', 'Sa 17', 'So 18'],
  43: ['Mo 19', 'Di 20', 'Mi 21', 'Do 22', 'Fr 23', 'Sa 24', 'So 25'],
};

/** Open items of each week's tray in the default seed (counted at 1440 with the bar open, `trayCount`). */
export const TRAY_COUNT: Record<number, number> = { 40: 22, 41: 20, 42: 22, 43: 35 };

export const WINDOWS = [
  { name: '1440 × 900', width: 1440, height: 900 },
  { name: '1229 × 584', width: 1229, height: 584 },
] as const;

/** Days of the visible page (date bar: „Fr 9, heute“ → „Fr 9“). */
export async function shownDays(page: Page): Promise<string[]> {
  return page
    .locator(CUR)
    .first()
    .evaluate((el) => Array.from(el.children).map((c) => (c.getAttribute('aria-label') ?? '').replace(/, heute$/, '')));
}

/** The KW of the head's title („Woche oder Tag wählen: KW 41 · Oktober 2026“). */
export async function titleKw(page: Page): Promise<number> {
  const label = (await page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / }).first().getAttribute('aria-label')) ?? '';
  return Number(/KW (\d+)/.exec(label)?.[1] ?? -1);
}

/**
 * The tray's count: the handle's name („Ablage ausklappen · 4 offen“) where the tray is shut into the head, else the count in its
 * head („· 4 offen“ in the bar or the row; r14-sl1, L-78: „Ablage · 4“ where „offen“ does not fit beside the head's three buttons).
 */
export async function trayCount(page: Page): Promise<number> {
  return page.evaluate((scene) => {
    const root = document.querySelector(scene);
    if (!root) return -1;
    for (const el of Array.from(root.querySelectorAll('[aria-label]'))) {
      const m = /^Ablage (?:aus|ein)klappen · (\d+) offen/.exec(el.getAttribute('aria-label') ?? '');
      if (m) return Number(m[1]);
    }
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-calsidehead], [data-calside="open"], [data-caltray]'))) {
      const m = /(\d+) (?:offen|ohne Tag)/.exec(el.innerText) ?? /Ablage · (\d+)/.exec(el.innerText);
      if (m) return Number(m[1]);
    }
    return -1;
  }, SCENE);
}

/** Title, the shown page and the tray all show week `kw` (the tray its own week: no other week chosen). */
export async function expectWeek(page: Page, kw: number, what: string): Promise<void> {
  await expect.poll(() => titleKw(page), { message: `${what}: title` }).toBe(kw);
  // the week view shows the whole week; below 768 px (Tag, 3 Tage) the shown days lie in it
  await expect
    .poll(async () => {
      const days = await shownDays(page);
      return days.length === 7 ? days.join(' ') : days.length > 0 && days.every((d) => WEEK_DAYS[kw].includes(d)) ? WEEK_DAYS[kw].join(' ') : days.join(' ');
    }, { message: `${what}: days of the shown page` })
    .toBe(WEEK_DAYS[kw].join(' '));
  await expect.poll(() => trayCount(page), { message: `${what}: the tray's count` }).toBe(TRAY_COUNT[kw]);
}

/** Items made in this test (a new item is „Neuer Termin“ or „Neue Aufgabe“) and the open title field. */
export const madeItems = (page: Page) => page.locator(`${SCENE} [data-itemid][aria-label^="Neuer Termin"], ${SCENE} [data-itemid][aria-label^="Neue Aufgabe"]`);
export const titleField = (page: Page) => page.getByRole('textbox', { name: 'Titel bearbeiten' });

/** Shuts the tray (the bar or the row): its own button „Ablage einklappen“. */
export async function shutTray(page: Page): Promise<void> {
  await page.locator(SCENE).getByRole('button', { name: /^Ablage einklappen/ }).filter({ visible: true }).first().click();
  await expect(page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen/ }).filter({ visible: true }).first()).toBeVisible();
  await page.waitForTimeout(400);
}

/** Opens the calendar at a window, in a view, with the tray open or shut. */
export async function setup(page: Page, win: { width: number; height: number }, view: KalenderModus, tray: 'auf' | 'zu'): Promise<void> {
  await page.setViewportSize({ width: win.width, height: win.height });
  await gotoReady(page, '/calendar');
  await kalenderModus(page, view);
  await page.waitForTimeout(300);
  // below 768 px the tray starts shut (its band's head line)
  if (tray === 'zu' && (await page.locator(SCENE).getByRole('button', { name: /^Ablage einklappen/ }).filter({ visible: true }).count()) > 0) await shutTray(page);
  await expectWeek(page, 41, 'start');
}

/** A point of the date bar of the shown page (on a day head, never a control), `fx` of its width from the left. */
export async function dateBarPoint(page: Page, fx = 0.7): Promise<Point> {
  const b = await boxOf(page.locator(CUR).first());
  return { x: b.x + b.width * fx, y: b.y + b.height / 2 };
}

/**
 * A free point of the day body (the free area that creates on a click: `data-calfree`), in the right half of the shown page, at
 * least `room` px clear of the window's bottom; scanned from top to bottom.
 */
export async function freeBodyPoint(page: Page, room = 80): Promise<Point> {
  const p = await page.locator(CUR).last().evaluate((el, gap) => {
    // the body's visible window: the page inside its scroll container (the all-day row above is a free area too)
    let scroller: Element | null = el.parentElement;
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
    const r = el.getBoundingClientRect();
    const s = scroller ? scroller.getBoundingClientRect() : r;
    const x0 = r.left + r.width * 0.55;
    const x1 = r.right - 24;
    const y0 = Math.max(r.top, s.top) + 12;
    const y1 = Math.min(r.bottom, s.bottom, window.innerHeight) - gap;
    for (let y = y0; y < y1; y += 10) {
      for (let x = x1; x > x0; x -= 14) {
        const at = document.elementFromPoint(x, y);
        if (at && el.contains(at) && at.closest('[data-calfree]') && !at.closest('[data-itemid]') && !at.closest('[role="button"]')) return { x, y };
      }
    }
    return null;
  }, room);
  if (!p) throw new Error('no free point in the day body');
  return p;
}

/** scrollTop of the day body. */
export async function bodyScrollTop(page: Page): Promise<number> {
  return page.locator(CUR).last().evaluate((el) => {
    for (let n: Element | null = el; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) return Math.round(n.scrollTop);
    return -1;
  });
}
