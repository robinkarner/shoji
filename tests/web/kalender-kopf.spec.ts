// Kalenderkopf (r13-kk1; Auftrag runde13-los-m, Paket KK1; ADR 0020; Robin N113 „Ja, mit dem neuen Wähler (Empfehlung)“, N025
// „Hute oben rechts zu Akutelle KW“, N022 „mit etwasmehr margin von oben zur trennlinie“, N017 „auch pfeile nächste vorherige
// woche größer“, N022 „seiten abstands links zu alle interessen projekte sport zu groß in ipad ansicht“). Abnahme in Zahlen:
// - a click on the title opens the month (1st click), a click on a week or a day jumps (2nd click) – week, 3 days, day and the
//   phone (4 cases) after KK1-E1 (a day shows that day, a week its Monday; the week view shows the picked week);
// - the grid 0 px during the jump, the day columns in every frame (no empty page);
// - render probe: opening and paging the month 0 renders of Calendar and the day columns (counter case: the pick ≥ 1);
// - T and the button „Aktuelle KW“ jump alike (week: the current week, day and 3 days: today; the body scrolled to now); 0 hits
//   „Heute“ as a label in the bar; arrows 40 px wide with the mouse, chevron 20 px, 44 px at the touch;
// - the first filter chip at 820 and 1180 px at most 16 ± 1 px from the left edge and never further than before (12 px in the
//   row, 14 px in the bar: measured before the package, KK1-E3 – it stays);
// - the head at 768 px holds the title, the buttons of KD4 and the bar without overlap.
// Clock: Fri 9 Oct 2026 10:00 (KW 41, fixtures.ts); the default seed.

import { chromium, type Locator, type Page } from '@playwright/test';

import { PANEL_STAGE_WIDTHS } from '../../src/core/layout/panelWidth';
import { calendarHeadLevel, calendarHeadNeed, HEAD_RESERVE, headBeside, type HeadBesideForm, headParts } from '../../src/core/layout/calendarHead';
import { sidebarWidthFor } from '../../src/core/layout/calendarSidebar';

import { ansichtMenue, kalenderModus, kalenderModusJetzt, kalenderModusKnopf } from './ansicht';
import { boxOf, dailyBackupOff, expect, fixClock, freezeDevServer, gotoReady, scrimArmed, test } from './fixtures';
import { panelSideSwitch } from './gestaltungZustaende';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
/** r14-sl1 (E17): the details over the calendar (768–1327 px) – the narrow stage, 384 px (überholt: 320). */
const OVERLAY = PANEL_STAGE_WIDTHS.compact.narrow;
/** Screenshots of the changed places for the proof (only when asked: KK1_SHOTS=<folder>). */
const SHOTS = process.env.KK1_SHOTS;
/** CPU throttling of the recorded jumps (only when asked: KK1_CPU=<rate>; the proof's counter case). */
const CPU = Number(process.env.KK1_CPU ?? 0) || 0;

const title = (page: Page) => page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen: / });
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Woche oder Tag wählen' });
const picker = (page: Page) => page.locator('[data-datepicker]');
const field = (page: Page) => picker(page).locator('[data-dpinput]');
const monthHead = (page: Page) => picker(page).locator('[data-dpmonth]');
const kwCell = (page: Page, week: string) => picker(page).locator(`[data-dpkw="${week}"]`);
const pickRow = (page: Page, week: string) => picker(page).locator(`[data-dprow="${week}"]`);
const dayCell = (page: Page, date: string) => picker(page).locator(`[data-dpcell="${date}"]`).last();
const nav = (page: Page) => page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).filter({ visible: true }).first();
const navButton = (page: Page, name: string) => nav(page).getByRole('button', { name, exact: true });
const viewButton = (page: Page, name: 'Tag' | '3 Tage' | 'Woche') => page.locator(SCENE).getByRole('button', { name, exact: true });

/** Days of the visible page (date bar: „Do 5“, „Fr 9, heute“ → „Fr 9“). */
const shownDays = (page: Page) =>
  page
    .locator(CUR)
    .first()
    .evaluate((el) => Array.from(el.children).map((c) => (c.getAttribute('aria-label') ?? '').replace(/, heute$/, '')));

interface JumpFrame {
  /** Top of the date bar and of the day body (the grid). */
  bar: number;
  body: number;
  /** Every row (date bar, all-day, body) has a mounted page under three points of the window (left, middle, right). */
  covered: boolean;
  /** Day heads of the date bar's page under the middle. */
  days: number;
}

/**
 * Records every frame of `action` and `ms` after it: where the grid stands and whether each row of pages has a mounted page under
 * the window (a far jump must never show an empty page – the track goes there with the commit that mounts it).
 */
async function recordJump(page: Page, action: () => Promise<void>, ms = 900): Promise<JumpFrame[]> {
  const win = await page.locator(CUR).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, width: r.width };
  });
  await page.evaluate((w) => {
    const g = window as unknown as { __kk: JumpFrame[]; __kkOn: boolean };
    g.__kk = [];
    g.__kkOn = true;
    const xs = [w.left + 8, w.left + w.width / 2, w.left + w.width - 8];
    const tick = () => {
      if (!g.__kkOn) return;
      const scene = document.querySelector('[data-tabscene="active"]');
      const pages = scene ? Array.from(scene.querySelectorAll<HTMLElement>('[data-calpage]')) : [];
      const current = pages.filter((p) => p.dataset.calpage === 'current');
      const rowTops = [...new Set(pages.map((p) => Math.round(p.getBoundingClientRect().top)))];
      const under = (top: number, x: number) =>
        pages.find((p) => {
          const r = p.getBoundingClientRect();
          return Math.round(r.top) === top && r.left <= x && r.right >= x;
        });
      const covered = rowTops.length > 0 && rowTops.every((top) => xs.every((x) => !!under(top, x)));
      const barPage = rowTops.length ? under(Math.min(...rowTops), xs[1]) : undefined;
      const round = (el: Element | undefined) => (el ? Math.round(el.getBoundingClientRect().top * 10) / 10 : -1);
      g.__kk.push({ bar: round(current[0]), body: round(current[current.length - 1]), covered, days: barPage ? barPage.children.length : 0 });
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, win);
  // KK1_CPU=<rate>: the jump under CPU throttling (the counter case of the proof, never in a normal run)
  const cdp = CPU ? await page.context().newCDPSession(page) : undefined;
  await cdp?.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await page.waitForTimeout(60);
  await action();
  await page.waitForTimeout(ms * (CPU ? 3 : 1));
  await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp?.detach();
  return page.evaluate(() => {
    const g = window as unknown as { __kk: JumpFrame[]; __kkOn: boolean };
    g.__kkOn = false;
    return g.__kk;
  });
}

/** The jump's frames: the grid stays (0 px, rounding ≤ 0.5), every frame shows mounted pages, the last one `days` day heads. */
function checkJump(name: string, frames: JumpFrame[], days: number): void {
  expect(frames.length, `${name}: frames`).toBeGreaterThan(10);
  const trace = frames.map((f) => `${f.bar}|${f.body}|${f.covered ? 'x' : '-'}${f.days}`).join(' ');
  const moved = (k: 'bar' | 'body') => Math.max(...frames.map((f) => Math.abs(f[k] - frames[0][k])));
  expect(moved('bar'), `${name}: the date bar moved (${trace})`).toBeLessThanOrEqual(0.5);
  expect(moved('body'), `${name}: the day body moved (${trace})`).toBeLessThanOrEqual(0.5);
  expect(frames.filter((f) => !f.covered).length, `${name}: frames with an empty page (${trace})`).toBe(0);
  expect(frames[frames.length - 1].days, `${name}: day heads at the end`).toBe(days);
}

/** Opens the month from the title; at the touch the opening tap's ghost click must not close it. */
async function openMonth(page: Page, how: 'click' | 'tap' = 'click'): Promise<void> {
  if (how === 'tap') await title(page).tap();
  else await title(page).click();
  await expect(dialog(page)).toBeVisible();
  await scrimArmed(page);
  await expect(dialog(page), 'the opening press does not close it').toBeVisible();
}

/**
 * The scroll top of the day body (first set to `top`, if given). Waits for the body of the current page: right after paging its old
 * one may be gone and the new one not mounted yet (under load 500 ms were not enough).
 */
async function bodyScroll(page: Page, top?: number): Promise<number> {
  let found: number | null = null;
  const read = async () => {
    found = await page.locator(CUR).evaluateAll((els, y) => {
      for (const el of els.reverse()) {
        for (let n: HTMLElement | null = el as HTMLElement; n; n = n.parentElement) {
          if (!/(auto|scroll)/.test(getComputedStyle(n).overflowY)) continue;
          if (y !== undefined) n.scrollTop = y;
          return Math.round(n.scrollTop);
        }
      }
      return null;
    }, top);
    return found;
  };
  await expect.poll(read, { message: 'the scroll container of the day body' }).not.toBeNull();
  return found!;
}
const scrollBody = (page: Page, top: number) => bodyScroll(page, top);

/** How many items are stored (the mounted pages vary with paging, the store does not). */
const storedItems = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const count = req.result.transaction('items', 'readonly').objectStore('items').count();
          count.onsuccess = () => {
            resolve(count.result);
            req.result.close();
          };
          count.onerror = () => reject(count.error);
        };
      }),
  );

/** The left edge of the first filter chip („alle“) of the visible tray: the row or the bar. */
/**
 * The tray's filter: its left edge (K10: every row of the tray at x 16) and where it stands. r14-ka2 (requirement 5, E15; L-78):
 * the one selector „Alle Spalten ▾“ in the bar or the drawer (a closed drawer is opened first). Überholt: the chip „alle“ of
 * the row or the bar.
 */
async function firstChipLeft(page: Page, place: 'drawer' | 'bar'): Promise<{ left: number; place: 'drawer' | 'bar' }> {
  // Nachbesserung r14-ka2 (R14-KA2-B1): the caller names the place E15 gives – the tray is waited for there, never counted once
  // (a count before the commit of the place found nothing and went on with the wrong tray)
  if (place === 'drawer') {
    await expect(page.locator(`${SCENE} [data-caldrawer]`), 'the tray is the drawer (E15)').toHaveCount(1);
    if ((await page.locator(`${SCENE} [data-caldrawer="open"]`).count()) === 0) {
      await trayButton(page).tap();
      await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
      await page.waitForTimeout(400);
    }
  } else await expect(page.locator(`${SCENE} [data-calside="open"]`), 'the tray is the bar beside the grid (E15)').toHaveCount(1);
  const chip = page.locator(`${SCENE} [data-trayfilter]`).filter({ visible: true }).first();
  const box = await boxOf(chip);
  const inDrawer = await chip.evaluate((el) => !!el.closest('[data-caldrawer]'));
  return { left: Math.round(box.x * 10) / 10, place: inDrawer ? 'drawer' : 'bar' };
}

async function shot(page: Page, name: string, clip: { x: number; y: number; width: number; height: number }): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png`, clip });
}

/** The calendar's head row: the title's row (`data-calhead`); in the wide head the title stands in the row's left group. */
const headRow = (page: Page) => title(page).locator('xpath=ancestor::*[@data-calhead][1]');

/**
 * The head's surfaces in order: none overlaps the next, the last one ends inside the head's padding. The wide head's left group
 * (tray button, switches, title – one wrapper since the rework R13-GK2-G1) counts by its children.
 */
async function headFits(page: Page, pad: number): Promise<string> {
  const rows = await title(page).evaluate((t) =>
    Array.from(t.closest('[data-calhead]')!.children)
      .flatMap((c) => (c !== t && c.contains(t) ? Array.from(c.children) : [c]))
      .map((c) => {
        const r = c.getBoundingClientRect();
        return { name: c.getAttribute('aria-label') ?? (c.textContent ?? '').slice(0, 16), left: r.left, right: r.right, width: r.width };
      })
      .filter((r) => r.width > 0),
  );
  const vw = page.viewportSize()!.width;
  const trace = rows.map((r) => `${r.name}:${Math.round(r.left)}-${Math.round(r.right)}`).join(' ');
  for (let i = 1; i < rows.length; i++) expect(rows[i].left, `overlap before ${rows[i].name} (${trace})`).toBeGreaterThanOrEqual(rows[i - 1].right - 0.5);
  expect(rows[rows.length - 1].right, `the head's last control inside (${trace})`).toBeLessThanOrEqual(vw - pad + 0.5);
  return trace;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Desktop 1440 × 900 (mouse; the tray as the bar, the bar ‹ Aktuelle KW › in it)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalenderkopf: Monat zum Springen (Maus 1440)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Woche: Titel öffnet den Monat angedockt (1. Klick), eine KW springt (2. Klick) – ohne Rastersprung, nie eine leere Seite; ferne Woche über den Monat', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const t = title(page);
    await expect(t).toHaveAccessibleName('Woche oder Tag wählen: KW 41 · Oktober 2026');
    await expect(t).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(t).toHaveAttribute('aria-expanded', 'false');
    await expect(t).toHaveAttribute('title', 'Woche oder Tag wählen');
    // 1st click: docked under the title, the shown week as the band, no day picked (the whole week is shown), busy days dotted
    await t.click();
    await expect(dialog(page)).toBeVisible();
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    await expect(t).toHaveAttribute('aria-expanded', 'true');
    const tb = await boxOf(t);
    const pb = await boxOf(picker(page));
    expect(pb.y, 'under the title').toBeGreaterThanOrEqual(tb.y + tb.height - 1);
    expect(Math.abs(pb.x - tb.x), 'at the title').toBeLessThanOrEqual(24);
    await expect(field(page)).toHaveValue('KW 41 2026');
    await expect(pickRow(page, '2026-W41')).toHaveAttribute('data-dpstate', /\bselected\b/);
    await expect(dayCell(page, '2026-10-09')).not.toHaveAttribute('data-dpstate', /\bselected\b/);
    await expect(picker(page).locator('[data-dpmark]').first()).toBeAttached();
    await shot(page, '1440-monat', { x: Math.max(0, tb.x - 40), y: tb.y - 12, width: 420, height: pb.y + pb.height - tb.y + 24 });
    // 2nd click: KW 45 (four weeks on – a far jump, not mounted before)
    const far = await recordJump(page, () => kwCell(page, '2026-W45').click());
    await expect(dialog(page)).toHaveCount(0);
    await expect(t).toHaveAccessibleName('Woche oder Tag wählen: KW 45 · November 2026');
    await expect.poll(() => shownDays(page)).toEqual(['Mo 2', 'Di 3', 'Mi 4', 'Do 5', 'Fr 6', 'Sa 7', 'So 8']);
    checkJump('KW 41 → KW 45', far, 7);
    // a near one (the week before, the spring as ‹ ›; the month opens on November) and a far one through the month: KW 50
    await openMonth(page);
    const near = await recordJump(page, () => kwCell(page, '2026-W44').click());
    await expect.poll(() => shownDays(page)).toEqual(['Mo 26', 'Di 27', 'Mi 28', 'Do 29', 'Fr 30', 'Sa 31', 'So 1']);
    checkJump('KW 45 → KW 44', near, 7);
    await openMonth(page);
    for (const month of ['2026-11', '2026-12']) {
      await picker(page).locator('[data-dpnext]').click();
      await expect(monthHead(page)).toHaveAttribute('data-dpmonth', month);
    }
    // a day of the week view's month: its week (the anchor on that day)
    const day = await recordJump(page, () => dayCell(page, '2026-12-10').click());
    await expect(t).toHaveAccessibleName('Woche oder Tag wählen: KW 50 · Dezember 2026');
    await expect.poll(() => shownDays(page)).toEqual(['Mo 7', 'Di 8', 'Mi 9', 'Do 10', 'Fr 11', 'Sa 12', 'So 13']);
    checkJump('KW 44 → Do 10.12.', day, 7);
    // a switch to „Tag“ shows the picked day (the anchor stood on it)
    await viewButton(page, 'Tag').click();
    await expect.poll(() => shownDays(page)).toEqual(['Do 10']);
  });

  test('3 Tage und Tag: ein Tag zeigt diesen Tag, eine Woche ihren Montag (KK1-E1); das Feld nennt den ersten Tag', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await viewButton(page, '3 Tage').click();
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9', 'Sa 10', 'So 11']);
    await openMonth(page);
    await expect(field(page)).toHaveValue('9.10.2026');
    await expect(dayCell(page, '2026-10-09')).toHaveAttribute('data-dpstate', /\bselected\b/);
    const d3 = await recordJump(page, () => dayCell(page, '2026-10-22').click());
    await expect.poll(() => shownDays(page)).toEqual(['Do 22', 'Fr 23', 'Sa 24']);
    checkJump('3 Tage → Do 22', d3, 3);
    await openMonth(page);
    const w3 = await recordJump(page, () => kwCell(page, '2026-W40').click());
    await expect.poll(() => shownDays(page)).toEqual(['Mo 28', 'Di 29', 'Mi 30']);
    checkJump('3 Tage → KW 40', w3, 3);
    await viewButton(page, 'Tag').click();
    await expect.poll(() => shownDays(page)).toEqual(['Mo 28']);
    await openMonth(page);
    // the month opens on September (the shown day's)
    const d1 = await recordJump(page, () => dayCell(page, '2026-09-16').click());
    await expect.poll(() => shownDays(page)).toEqual(['Mi 16']);
    checkJump('Tag → Mi 16', d1, 1);
    await openMonth(page);
    const w1 = await recordJump(page, () => kwCell(page, '2026-W38').click());
    await expect.poll(() => shownDays(page)).toEqual(['Mo 14']);
    checkJump('Tag → KW 38', w1, 1);
  });

  test('Tasten (G27-E1): Enter, Leertaste und ↓ öffnen, ein Zeichen öffnet mit ihm im Feld; nach einem Sprung mit der Maus führt T zurück', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const t = title(page);
    // focused without a pointer press: the keys belong to the title (as to every control reached by Tab)
    await t.focus();
    for (const key of ['Enter', ' ', 'ArrowDown']) {
      await page.keyboard.press(key);
      await expect(dialog(page), key).toBeVisible();
      await expect(field(page), `${key}: the first focus in the field`).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
      await expect(t, `${key}: Esc gives the focus back`).toBeFocused();
    }
    // a typed character opens with it in the field (the calendar's T, digits and N do not act here)
    await page.keyboard.press('k');
    await expect(dialog(page)).toBeVisible();
    await expect(field(page)).toHaveValue('k');
    await page.keyboard.type('w 50');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect(t).toHaveAccessibleName('Woche oder Tag wählen: KW 50 · Dezember 2026');
    await page.keyboard.press('t');
    await expect(dialog(page), 'T on the title reached by keys opens with „t“').toBeVisible();
    await expect(field(page)).toHaveValue('t');
    await page.keyboard.press('Escape');
    // with the mouse (the month opens on December): the title clicked, a week picked – T leads back to the current week, the window stays shut
    await t.click();
    await expect(dialog(page)).toBeVisible();
    await scrimArmed(page);
    await kwCell(page, '2026-W52').click();
    await expect(t).toHaveAccessibleName('Woche oder Tag wählen: KW 52 · Dezember 2026');
    await page.keyboard.press('t');
    await expect(t).toHaveAccessibleName('Woche oder Tag wählen: KW 41 · Oktober 2026');
    await expect(dialog(page)).toHaveCount(0);
    // BM-21: a click beside – on the free grid, where a click would create an item (KD4) – closes only the window
    const items = await storedItems(page);
    await t.click();
    await expect(dialog(page)).toBeVisible();
    await scrimArmed(page);
    const grid = await boxOf(page.locator(CUR).last());
    await page.mouse.click(grid.x + grid.width - 60, grid.y + grid.height - 40);
    await expect(dialog(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await storedItems(page), 'nothing created below').toBe(items);
    await expect(page.getByRole('textbox', { name: 'Titel bearbeiten' })).toHaveCount(0);
    await expect(t).toHaveAccessibleName('Woche oder Tag wählen: KW 41 · Oktober 2026');
  });

  test('Render-Probe: Öffnen, 3× Blättern im Monat und 8 Tasten darin – Calendar, Tagesspalten und Blöcke 0 (Titel und Fenster > 0); Gegenfall: die Wahl rendert den Kalender', async ({ page }) => {
    await gotoReady(page, '/calendar?hud=1');
    const windowStart = (label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
    const windowStop = () => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Record<string, number> } }).__appRenderWindow.stop());
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    await page.waitForTimeout(400);
    expect(await windowStart('kk1-open')).toBe(true);
    await title(page).click();
    await expect(dialog(page)).toBeVisible();
    await scrimArmed(page);
    for (const month of ['2026-11', '2026-12', '2027-01']) {
      await picker(page).locator('[data-dpnext]').click();
      await expect(monthHead(page)).toHaveAttribute('data-dpmonth', month);
    }
    await field(page).focus();
    await page.keyboard.press('ArrowDown');
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight']) await page.keyboard.press(key);
    await page.waitForTimeout(300);
    const opened = await windowStop();
    test.info().annotations.push({ type: 'renders-open', description: JSON.stringify(opened) });
    expect(opened.Calendar ?? 0, 'Calendar').toBe(0);
    expect(opened.DayColumn ?? 0, 'DayColumn').toBe(0);
    expect(opened.Block ?? 0, 'Block').toBe(0);
    expect(opened.CalendarTitle ?? 0, 'the title itself renders (open)').toBeGreaterThanOrEqual(1);
    expect(opened.DatePicker ?? 0, 'the window renders (paging, the stop)').toBeGreaterThanOrEqual(10);
    // counter case in the same run: the pick (Enter on the focused day) renders the calendar
    expect(await windowStart('kk1-pick')).toBe(true);
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    const picked = await windowStop();
    test.info().annotations.push({ type: 'renders-pick', description: JSON.stringify(picked) });
    expect(picked.Calendar ?? 0, 'Calendar after the pick').toBeGreaterThanOrEqual(1);
    await expect(title(page), 'the calendar jumped').not.toHaveAccessibleName(/: KW 41 /);
  });
});

test.describe('Kalenderkopf: „Aktuelle KW“ und Pfeile (Maus 1440)', { tag: ['@desktop', '@kalender'] }, () => {
  test('„Aktuelle KW“ in der Woche, „Heute“ in Tag und 3 Tage: Name, Tooltip mit T; Woche → aktuelle KW, Tag und 3 Tage → heute; Taste und Knopf gleich (samt Scroll zur Jetzt-Zeit); Pfeile quadratisch 34 px, Chevron 20', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const cur = navButton(page, 'Zur aktuellen KW');
    await expect(cur).toHaveText('Aktuelle KW');
    await expect(cur).toHaveAttribute('title', 'Zur aktuellen KW (T)');
    await expect(cur).toHaveAttribute('aria-keyshortcuts', 'T');
    await expect(nav(page).getByText('Heute', { exact: true })).toHaveCount(0);
    await expect(page.locator(SCENE).getByRole('button', { name: 'Zu heute', exact: true })).toHaveCount(0);
    // r13-gk2 (N187, SPEZ §4.2): the recipe of the head's surfaces – the group 34 px high with the mouse, ‹ and › square; the
    // chevron stays 20 px (KK1-E2). Überholt durch N187: 40 px breite Pfeile in einer 32 px hohen Leiste
    for (const name of ['Woche zurück', 'Woche vor']) {
      const b = await boxOf(navButton(page, name));
      expect([Math.round(b.width), Math.round(b.height)], `${name}: a square`).toEqual([34, 34]);
      const icon = await boxOf(navButton(page, name).locator('svg'));
      expect(Math.round(icon.width), `${name}: chevron`).toBe(20);
    }
    expect(Math.round((await boxOf(nav(page))).height), 'the group').toBe(34);
    await expect(cur.getByText('Aktuelle KW')).toHaveCSS('font-size', '14px');
    // Inter 600 like every word of a head button (the family carries the weight)
    await expect(cur.getByText('Aktuelle KW')).toHaveCSS('font-family', /Inter_600SemiBold/);
    const navBox = await boxOf(nav(page));
    await shot(page, '1440-leiste', { x: navBox.x - 8, y: navBox.y - 8, width: navBox.width + 16, height: navBox.height + 16 });
    // week: three weeks on, then the button – the current week; T does the same, both scroll the body to now
    for (let i = 0; i < 3; i++) await navButton(page, 'Woche vor').click();
    await expect.poll(() => shownDays(page)).toEqual(['Mo 26', 'Di 27', 'Mi 28', 'Do 29', 'Fr 30', 'Sa 31', 'So 1']);
    await scrollBody(page, 0);
    await cur.click();
    await expect.poll(() => shownDays(page)).toEqual(['Mo 5', 'Di 6', 'Mi 7', 'Do 8', 'Fr 9', 'Sa 10', 'So 11']);
    await page.waitForTimeout(500);
    const byButton = await bodyScroll(page);
    for (let i = 0; i < 3; i++) await navButton(page, 'Woche vor').click();
    await scrollBody(page, 0);
    await page.locator('body').click({ position: { x: 2, y: 2 } }).catch(() => undefined);
    await page.keyboard.press('t');
    await expect.poll(() => shownDays(page)).toEqual(['Mo 5', 'Di 6', 'Mi 7', 'Do 8', 'Fr 9', 'Sa 10', 'So 11']);
    await page.waitForTimeout(500);
    const byKey = await bodyScroll(page);
    expect(Math.abs(byKey - byButton), `scroll by T ${byKey}, by the button ${byButton}`).toBeLessThanOrEqual(1);
    // day and 3 days: today – r14-gf17 (GF17 requirement 7, Konsistenz K16): there the middle says where it goes, „Heute“
    // (name „Zu heute“, tooltip with T); the week keeps „Aktuelle KW“
    await viewButton(page, 'Tag').click();
    const heute = navButton(page, 'Zu heute');
    await expect(heute).toHaveText('Heute');
    await expect(heute).toHaveAttribute('title', 'Zu heute (T)');
    await expect(nav(page).getByText('Aktuelle KW', { exact: true })).toHaveCount(0);
    for (let i = 0; i < 2; i++) await navButton(page, 'Tag vor').click();
    await expect.poll(() => shownDays(page)).toEqual(['So 11']);
    await heute.click();
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9']);
    await viewButton(page, '3 Tage').click();
    await expect(heute).toHaveText('Heute');
    await navButton(page, '3 Tage vor').click();
    await expect.poll(() => shownDays(page)).not.toContain('Fr 9');
    await heute.click();
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9', 'Sa 10', 'So 11']);
    await viewButton(page, 'Woche').click();
    await expect(cur).toHaveText('Aktuelle KW');
  });

  // r13-gk5 (Robin N195 „das Kalenderwoche switchen … gehört in diese oberste Leiste“): ‹ Aktuelle KW › left the tray – N022
  // („mit etwasmehr margin von oben zur trennlinie“). r14-ka2 (E15, L-78): at 1024 the tray is the drawer below the calendar's
  // head; its own head row („Ablage einklappen“, „Ablage · 4 offen“, „⋯“) is as high as the head and centred in it – the button
  // stands 11 px under the line above it. Überholt durch r14-ka2: „der Kopf der Ablage-Zeile 14 px unter der Trennlinie“.
  test('N022: der Kopf der Schublade steht unter dem Kalenderkopf, „Ablage einklappen“ mittig in seiner Zeile, ‹ Aktuelle KW › im Kalenderkopf (1024 × 768)', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await gotoReady(page, '/calendar');
    await trayButton(page).click();
    const drawerHead = page.locator(`${SCENE} [data-caldrawer="open"] [data-drawerhead]`).first();
    await expect(drawerHead).toBeVisible();
    const row = await boxOf(drawerHead);
    const h = await boxOf(head(page));
    expect(Math.abs(row.y - (h.y + h.height)), 'the drawer starts below the calendar head’s line').toBeLessThanOrEqual(0.5);
    const fold = await boxOf(drawerHead.getByRole('button', { name: 'Ablage einklappen', exact: true }));
    expect(Math.abs(fold.y + fold.height / 2 - (row.y + (row.height - 1) / 2)), 'centred in its row').toBeLessThanOrEqual(0.5);
    await expect(drawerHead.getByRole('toolbar', { name: 'Navigation' })).toHaveCount(0);
    await expect(head(page).getByRole('toolbar', { name: 'Navigation' })).toBeVisible();
    await shot(page, '1024-ablagekopf', { x: 0, y: h.y, width: 1024, height: row.y + row.height - h.y + 12 });
  });
});

test.describe('Kalenderkopf am Tablet 768 × 1024 (Platz neben den Knöpfen aus KD4)', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 768, height: 1024 } });
  test('Titel „KW 41“ mit Pfeil, „+ Aufgabe“/„Termin“, Zeitbereiche und – Ablage eingeklappt – die Leiste: nichts überlappt, nichts läuft über', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // r13-gk5 (K7): the tight head keeps the month's short name („Okt“, never no month). Überholt durch N195: „KW 41“ alone
    await expect(title(page)).toHaveAccessibleName('Woche oder Tag wählen: KW 41 · Okt');
    await headFits(page, 16);
    const fold = page.locator(SCENE).getByRole('button', { name: 'Ablage einklappen', exact: true });
    if (await fold.count()) await fold.click();
    await expect(headRow(page).getByRole('toolbar', { name: 'Navigation' })).toBeVisible();
    const trace = await headFits(page, 16);
    test.info().annotations.push({ type: 'head-768', description: trace });
    const head = await boxOf(headRow(page));
    await shot(page, '768-kopf', { x: 0, y: head.y, width: 768, height: head.height });
    await openMonth(page);
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    const w = await recordJump(page, () => kwCell(page, '2026-W44').click());
    checkJump('768: KW 41 → KW 44', w, 7);
    await expect(title(page)).toHaveAccessibleName('Woche oder Tag wählen: KW 44 · Okt');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// iPad (820 × 1180 and 1180 × 820, touch) and phone (390 × 844)
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('Kalenderkopf am iPad (Touch)', { tag: ['@ipad', '@kalender'] }, () => {
  test('820 hoch: Tipp auf den Titel öffnet den Monat angedockt, eine KW springt; Pfeile 44 px; erster Filter-Chip bei 16 px (820 und 1180)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    for (const name of ['Woche zurück', 'Woche vor', 'Zur aktuellen KW']) {
      const b = await boxOf(navButton(page, name));
      expect(Math.round(b.height), `${name}: height`).toBeGreaterThanOrEqual(44);
      expect(Math.round(b.width), `${name}: width`).toBeGreaterThanOrEqual(44);
    }
    expect(Math.round((await boxOf(title(page))).height), 'the title as a target').toBeGreaterThanOrEqual(44);
    // r13-gk5 (N195, SPEZ-N195 §3.2 rule 1): one week control, in the head in every width – at 820 and 768 its middle a symbol
    // (level 3, „Aktuelle KW“ its name and tooltip), inside the window, never in the tray's row. Überholt durch N195: R13-KK1-B2
    // „in the tray's row the bar names itself „Aktuelle KW““
    for (const width of [820, 768]) {
      await page.setViewportSize({ width, height: 1180 });
      await expect(head(page).getByRole('toolbar', { name: 'Navigation' }), `${width}: in the head`).toBeVisible();
      await expect(page.locator(`${SCENE} [data-caltray]:not([data-calhead])`).getByRole('toolbar', { name: 'Navigation' }), `${width}: not in the tray`).toHaveCount(0);
      const bar = await boxOf(nav(page));
      expect(bar.x + bar.width, `${width}: inside the window`).toBeLessThanOrEqual(width + 0.5);
      expect(Math.round(bar.height), `${width}: one row`).toBeLessThanOrEqual(48);
    }
    await page.setViewportSize({ width: 820, height: 1180 });
    // r13-gk5 (K10, Abnahme „Ablage-Zeilen bei 16 ± 0,5“): every row of the tray starts at x 16 (KK1-E3 had kept the row's 12 and
    // the bar's 14: überholt durch N195)
    const tall = await firstChipLeft(page, 'drawer');
    test.info().annotations.push({ type: 'chip-820', description: JSON.stringify(tall) });
    expect(Math.abs(tall.left - 16), `first chip at 820 (${tall.place}) at x 16`).toBeLessThanOrEqual(0.5);
    await shot(page, '820-filter', { x: 0, y: 100, width: 420, height: 130 });
    await openMonth(page, 'tap');
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'docked');
    const jump = await recordJump(page, () => kwCell(page, '2026-W45').tap());
    await expect(title(page)).toHaveAccessibleName(/^Woche oder Tag wählen: KW 45/);
    await expect.poll(() => shownDays(page)).toEqual(['Mo 2', 'Di 3', 'Mi 4', 'Do 5', 'Fr 6', 'Sa 7', 'So 8']);
    checkJump('iPad: KW 41 → KW 45', jump, 7);
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect.poll(async () => Math.abs((await firstChipLeft(page, 'bar')).left - 16)).toBeLessThanOrEqual(0.5);
    const wide = await firstChipLeft(page, 'bar');
    test.info().annotations.push({ type: 'chip-1180', description: JSON.stringify(wide) });
    await shot(page, '1180-filter', { x: 0, y: 100, width: 420, height: 130 });
  });
});

test.describe('Kalenderkopf am Handy (390 × 844)', { tag: ['@mobile', '@kalender'] }, () => {
  test('Tipp auf „KW 41“ öffnet den Monat als Blatt, ein Tag springt (Tag-Ansicht); der Kopf läuft nicht über', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(title(page)).toHaveAccessibleName('Woche oder Tag wählen: KW 41');
    const before = await boxOf(title(page));
    expect(Math.round(before.height), 'the title as a target').toBeGreaterThanOrEqual(44);
    // r13-gk2 (SPEZ §4.4): from 390 px the phone's title carries its open-arrow (KW 54 + 10 + arrow 16 + its 2 × 4 px); below, it
    // is as wide as the plain title. Überholt durch N187: „no arrow“ at 390 (the old head's row was full there)
    expect(before.width, 'the title with its arrow at 390').toBeLessThanOrEqual(90);
    await expect(title(page).locator('svg')).toHaveCount(1);
    await headFits(page, 8);
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(title(page).locator('svg')).toHaveCount(0);
    expect((await boxOf(title(page))).width, 'as wide as the plain title at 360 (no arrow)').toBeLessThanOrEqual(64);
    await headFits(page, 8);
    await page.setViewportSize({ width: 390, height: 844 });
    // r14-ka1 (E14; L-78): the phone starts with three days now – the case jumps in the day view, as before
    await head(page).getByRole('button', { name: 'Tag', exact: true }).tap();
    await openMonth(page, 'tap');
    await expect(picker(page)).toHaveAttribute('data-datepicker', 'sheet');
    await expect(picker(page).getByText(/^Springen zu$/i)).toBeVisible();
    const sheet = await boxOf(picker(page));
    await shot(page, '390-blatt', { x: 0, y: Math.max(0, sheet.y - 70), width: 390, height: Math.min(844 - Math.max(0, sheet.y - 70), sheet.height + 70) });
    const day = await recordJump(page, () => dayCell(page, '2026-10-20').tap());
    await expect.poll(() => shownDays(page)).toEqual(['Di 20']);
    checkJump('Handy: Fr 9 → Di 20', day, 1);
    await expect(title(page)).toHaveAccessibleName('Woche oder Tag wählen: KW 43');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// r13-gk2 (Robin N187 „Zeitbereiche, Stunden komplett hässlich … vom Design abweichen“, „was ist, wenn das Seitenmenü offen ist“;
// docs/runde13/n187/SPEZ.md §4.2 to §4.4, §9 A7 and A8): Zeitbereiche | Stunden in the calendar's head as the same switch in the
// same size as Tag | 3 Tage | Woche; the head 57 px high (61 at the touch), its surfaces 34 (44); what yields when it gets tight;
// no overflow from 600 to 1920 px with and without tray and details.
// ---------------------------------------------------------------------------------------------------------------------------

const head = (page: Page) => page.locator(`${SCENE} [data-calhead]`);
const topBar = (page: Page) => page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`);
// r13-gk5: the handle's name carries its count („Ablage ausklappen · 4 offen“), the bar's and the row's own button „Ablage einklappen“
const trayButton = (page: Page) => page.locator(SCENE).getByRole('button', { name: /^Ablage (ein|aus)klappen/ }).filter({ visible: true }).first();

interface HeadMeasure {
  width: number;
  height: number;
  /** scrollWidth − clientWidth of the head. */
  over: number;
  /** The head's surfaces in order: name, left, right, top, height, has text. */
  parts: { name: string; left: number; right: number; top: number; height: number; text: string }[];
  /** Findings: a surface outside the head's padding, two that overlap, one that is cut. */
  bad: string[];
}

/**
 * Measures the calendar's head in the page: its outermost surfaces (buttons, switches, the navigation) from left to right – none
 * overlaps the next, the first and last keep the head's padding, none reaches out of the row, the head does not scroll.
 */
async function measureHead(page: Page): Promise<HeadMeasure> {
  return head(page).evaluate((row: HTMLElement) => {
    const SURFACE = '[data-segmented], [role="toolbar"], [role="button"]';
    // r13-gk5 (SPEZ-N195 §5.2): beside the open tray bar the head row starts with the bar's own head cell
    // (`data-calsidehead`) – the calendar's head is the row's other child (its padding 16)
    const el = row.querySelector<HTMLElement>(':scope > [data-calheadmain]') ?? row;
    const box = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const parts = [...el.querySelectorAll<HTMLElement>(SURFACE)]
      .filter((n) => !n.parentElement?.closest(SURFACE) || n.parentElement.closest(SURFACE) === el)
      .map((n) => {
        const r = n.getBoundingClientRect();
        return { name: (n.getAttribute('aria-label') ?? n.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 28), left: r.left, right: r.right, top: r.top, height: r.height, text: (n.textContent ?? '').trim() };
      })
      .filter((p) => p.right - p.left >= 1)
      .sort((a, b) => a.left - b.left);
    const bad: string[] = [];
    const px = (n: number) => Math.round(n * 10) / 10;
    parts.forEach((p, i) => {
      // the phone's title reaches 4 px over its gaps (its hover face): text and neighbours never touch – 0.5 px of rounding
      if (i > 0 && p.left < parts[i - 1].right - 0.5) bad.push(`„${p.name}“ ${px(p.left)} überlappt „${parts[i - 1].name}“ bis ${px(parts[i - 1].right)}`);
      if (p.top < box.top - 0.5 || p.top + p.height > box.bottom + 0.5) bad.push(`„${p.name}“ ragt aus der Zeile (${px(p.top)}–${px(p.top + p.height)} in ${px(box.top)}–${px(box.bottom)})`);
    });
    if (parts.length) {
      if (parts[0].left < box.left + padL - 4.5) bad.push(`„${parts[0].name}“ beginnt bei ${px(parts[0].left)} vor dem Rand ${px(box.left + padL)}`);
      const last = parts[parts.length - 1];
      if (last.right > box.right - padR + 0.5) bad.push(`„${last.name}“ endet bei ${px(last.right)} hinter dem Rand ${px(box.right - padR)}`);
    }
    const over = Math.max(el.scrollWidth - el.clientWidth, row.scrollWidth - row.clientWidth);
    if (over > 0) bad.push(`Kopf scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`);
    const outer = row.getBoundingClientRect();
    return { width: box.width, height: outer.height, over, parts, bad };
  });
}

/** Two frames after a resize (the head's level follows in the commit of the new width). */
const settleHead = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** What the head shows, as one word per part (for the trace). */
function headTrace(m: HeadMeasure): string {
  const has = (name: string) => m.parts.find((p) => p.name.startsWith(name));
  const month = /\d{4}/.test(has('Woche oder Tag wählen')?.text ?? '');
  const createText = !!has('Aufgabe anlegen')?.text;
  const eventText = !!has('Termin anlegen')?.text;
  const mode = m.parts.find((p) => p.text.includes('Zeitbereiche') && p.text.includes('Stunden'));
  const tray = has('Ablage');
  return `${month ? 'M' : '-'}${createText ? 'A' : '-'}${eventText ? 'T' : '-'}${mode ? 'Z' : '-'}${tray ? (tray.text ? 'L' : 'l') : '.'}${has('Navigation') ? 'N' : '.'}`;
}

/** Relative luminance of a css colour (rgb / rgba). */
const luminance = (css: string): number => {
  const m = css.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/)!;
  const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(Number(m[1])) + 0.7152 * lin(Number(m[2])) + 0.0722 * lin(Number(m[3]));
};

test.describe('Kalenderkopf: Zeitbereiche | Stunden als zweiter Umschalter (Maus 1440)', { tag: ['@desktop', '@kalender'] }, () => {
  test('beide Umschalter gleich hoch (34) mit 14 px Schrift, der Kopf 57 px; die Wahl steht nicht mehr in der Kopfzeile und schaltet das Raster', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await gotoReady(page, '/calendar');
    const h = await boxOf(head(page));
    expect(Math.round(h.height), 'the head: 56 px and its hairline').toBe(57);
    const switches = head(page).locator('[data-segmented="quiet"]');
    await expect(switches).toHaveCount(2);
    const view = await boxOf(switches.nth(0));
    const mode = await boxOf(switches.nth(1));
    expect([Math.round(view.height), Math.round(mode.height)], 'both switches 34 px high').toEqual([34, 34]);
    expect(Math.round(view.y), 'on one line').toBe(Math.round(mode.y));
    expect(Math.round(mode.x - (view.x + view.width)), '12 px between the switches').toBe(12);
    for (const label of ['Tag', '3 Tage', 'Woche', 'Zeitbereiche', 'Stunden']) await expect(head(page).getByText(label, { exact: true }), label).toHaveCSS('font-size', '14px');
    // text only: no symbol in a text face (SPEZ §4.2 „beide Umschalter nur mit Text“)
    await expect(switches.nth(1).locator('svg')).toHaveCount(0);
    // the chosen face is lighter than the track in the dark (1.40:1), raised – in both switches the same tones
    const tones = await switches.evaluateAll((list) =>
      list.map((el) => {
        const chosen = el.querySelector('[aria-pressed="true"]')!.firstElementChild as HTMLElement;
        const cs = getComputedStyle(el);
        return { track: cs.backgroundColor, face: getComputedStyle(chosen).backgroundColor, shadow: getComputedStyle(chosen).boxShadow, radius: getComputedStyle(chosen).borderRadius, trackRadius: cs.borderRadius, frame: `${cs.borderTopWidth} ${cs.borderTopColor}`, faceInset: Math.round((chosen.getBoundingClientRect().top - el.getBoundingClientRect().top) * 10) / 10 };
      }),
    );
    expect(tones[0], 'one recipe for both switches').toEqual(tones[1]);
    // r13-gk5 (R7-E2, fashion b): the track's 1-px frame in controlBorder – the frame of the week control and the create buttons;
    // the chosen face stays 2 px inside the track's edge (1 frame + 1 padding)
    const navFrame = await nav(page).evaluate((el) => {
      const frame = el.lastElementChild as HTMLElement;
      return `${getComputedStyle(frame).borderTopWidth} ${getComputedStyle(frame).borderTopColor}`;
    });
    expect(tones[0].frame, 'the frame of the week control').toBe(navFrame);
    expect(tones[0].frame.startsWith('1px')).toBe(true);
    expect(tones[0].faceInset, 'the chosen face 2 px inside').toBe(2);
    const ratio = (luminance(tones[0].face) + 0.05) / (luminance(tones[0].track) + 0.05);
    test.info().annotations.push({ type: 'umschalter dunkel', description: `Spur ${tones[0].track}, gewählt ${tones[0].face}, ${ratio.toFixed(2)}:1` });
    expect(ratio, 'chosen lighter than the track').toBeGreaterThanOrEqual(1.39);
    expect(tones[0].shadow, 'raised').not.toBe('none');
    // r14-fm2 (L-78 with N309, ME12): the track a control (4), the chosen face a part (2); überholt: 8 and 6
    expect([tones[0].trackRadius, tones[0].radius]).toEqual(['4px', '2px']);
    // every surface of the head is 34 px high (the title, the buttons, the tray button)
    const m = await measureHead(page);
    expect(m.bad).toEqual([]);
    for (const p of m.parts) expect(Math.round(p.height), `„${p.name}“`).toBe(34);
    // the top bar no longer holds the choice
    for (const name of ['Zeitbereiche anzeigen', 'Stunden anzeigen']) await expect(topBar(page).getByRole('button', { name })).toHaveCount(0);
    // the switch acts: Stunden shows the hour grid, the store's value at once (aria-pressed), and back
    // r13-gk3 (SPEZ §2.8, §3.2; R13-GK2-B4 a): „Zeitbereiche bearbeiten …“ is a row of the menu „Ansicht“ – no button in the head in
    // either mode (überholt: the slider beside the create buttons in Zeitbereiche)
    await kalenderModus(page, 'Stunden');
    await expect(page.locator(SCENE).getByRole('button', { name: 'Zeitbereiche bearbeiten' })).toHaveCount(0);
    expect(await kalenderModusJetzt(page)).toBe('Stunden');
    await kalenderModus(page, 'Zeitbereiche');
    await expect(page.locator(SCENE).getByRole('button', { name: 'Zeitbereiche bearbeiten' })).toHaveCount(0);
    // choosing a segment moves nothing: both switches keep their rectangles
    const after = [await boxOf(switches.nth(0)), await boxOf(switches.nth(1))];
    expect(after.map((b) => [Math.round(b.x * 10), Math.round(b.width * 10)])).toEqual([view, mode].map((b) => [Math.round(b.x * 10), Math.round(b.width * 10)]));
  });

  test('hell: gewählt weiß auf der Spur, dieselbe Rezeptur; auch „Aufgabe | Termin“ der Details-Leiste ist im Dunkeln gehoben', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await gotoReady(page, '/calendar');
    const light = await head(page).locator('[data-segmented="quiet"]').first().evaluate((el) => {
      const chosen = el.querySelector('[aria-pressed="true"]')!.firstElementChild as HTMLElement;
      return { track: getComputedStyle(el).backgroundColor, face: getComputedStyle(chosen).backgroundColor };
    });
    expect(luminance(light.face), 'chosen lighter than the track in the light too').toBeGreaterThan(luminance(light.track));
    // the details' switch (the small size) speaks the same language in the dark
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.locator(`${CUR} [data-itemid][data-calhover]`).first().click();
    const card = page.locator(`${SCENE} [data-detailcard]`).first();
    await expect(card).toBeVisible();
    const kind = card.locator('[data-segmented="quiet"]').first();
    await expect(kind).toBeVisible();
    const dark = await kind.evaluate((el) => {
      const chosen = el.querySelector('[aria-pressed="true"]')!.firstElementChild as HTMLElement;
      // (r14-bf: the laid-out height – the card unfolds from 92 % for 260 ms, its drawn box is smaller meanwhile)
      return { track: getComputedStyle(el).backgroundColor, face: getComputedStyle(chosen).backgroundColor, height: (el as HTMLElement).offsetHeight, font: getComputedStyle(el.querySelector('[aria-pressed="true"] [dir]') ?? chosen).fontSize };
    });
    test.info().annotations.push({ type: 'Aufgabe | Termin dunkel', description: JSON.stringify(dark) });
    expect(luminance(dark.face), 'Aufgabe | Termin: chosen lighter than the track').toBeGreaterThan(luminance(dark.track));
    // r14-bf (P07; L-78: before 28 px, „the small size“): in the card's head as high as „Details“ beside it, as in the details' head
    expect(Math.round(dark.height), 'as high as „Details“: 32 px').toBe(32);
    expect(dark.font).toBe('13px');
  });

  test('kein Überlauf von 600 bis 1920 px in 20-px-Schritten – Ablage offen und zu, mit und ohne Details, hinunter und hinauf; nie ein Knopf mit Text neben einem gleichrangigen ohne', async ({ page }) => {
    test.setTimeout(360_000);
    await gotoReady(page, '/calendar');
    const widths: number[] = [];
    for (let w = 1920; w >= 600; w -= 20) widths.push(w);
    const findings: string[] = [];
    const traces: string[] = [];
    const sweep = async (label: string, list: readonly number[]) => {
      let last = '';
      for (const w of list) {
        await page.setViewportSize({ width: w, height: 900 });
        await settleHead(page);
        const m = await measureHead(page);
        for (const b of m.bad) findings.push(`${label} ${w}: ${b}`);
        if (Math.round(m.height) !== 57) findings.push(`${label} ${w}: Kopf ${m.height} hoch`);
        // beside the details in the flow (from 1328 px) the head is the window minus the panel
        if (label.startsWith('Details') && w >= 1328 && m.width > w - 300) findings.push(`${label} ${w}: Kopf ${m.width} breit – die Details stehen nicht daneben`);
        // R13-GK2-G1: below, the details lie over the calendar – no surface of the head is cut by the overlay or lies under it
        if (label.startsWith('Details') && w < 1328) {
          const o = await page.locator(`${SCENE} [data-overlay="details"]`).first().boundingBox();
          for (const p of o ? m.parts : []) if (p.right > o!.x + 0.5 && p.left < o!.x + o!.width - 0.5) findings.push(`${label} ${w}: „${p.name}“ ${Math.round(p.left)}–${Math.round(p.right)} liegt unter der Leiste (${Math.round(o!.x)}–${Math.round(o!.x + o!.width)})`);
        }
        const t = headTrace(m);
        // the pair of create buttons switches together (SPEZ §4.3)
        if (t[1] !== '-' && t[2] === '-') findings.push(`${label} ${w}: „Aufgabe“ mit Text neben „Termin“ ohne`);
        if (t[1] === '-' && t[2] !== '-') findings.push(`${label} ${w}: „Termin“ mit Text neben „Aufgabe“ ohne`);
        if (t !== last) traces.push(`${label} ${w}: ${t}`);
        last = t;
      }
    };
    // the tray open (the stored choice of the seed), down and up (growing: a richer level only 16 px above its threshold)
    await sweep('Ablage offen ↓', widths);
    await sweep('Ablage offen ↑', [...widths].reverse());
    // the tray shut: the week navigation stands in the head
    await page.setViewportSize({ width: 1440, height: 900 });
    await settleHead(page);
    await trayButton(page).click();
    await expect(head(page).getByRole('toolbar', { name: 'Navigation' })).toBeVisible();
    await sweep('Ablage zu ↓', widths);
    await sweep('Ablage zu ↑', [...widths].reverse());
    // with the details: in the flow from 1328 px (the head is narrower than the window), over the calendar below; from 768 px on
    const wide = widths.filter((w) => w >= 768);
    for (const tray of ['zu', 'offen'] as const) {
      await page.setViewportSize({ width: 1920, height: 900 });
      await settleHead(page);
      if (tray === 'offen') await trayButton(page).click();
      await page.locator(`${CUR} [data-itemid][data-calhover]`).first().click();
      const card = page.locator(`${SCENE} [data-detailcard]`).first();
      await expect(card).toBeVisible();
      await card.getByRole('button', { name: 'Details', exact: true }).click();
      await expect(page.locator(`${SCENE} [data-panel="details"], ${SCENE} [data-overlay="details"]`).first()).toBeVisible();
      await page.waitForTimeout(450);
      await sweep(`Details, Ablage ${tray} ↓`, wide);
      const narrower = await head(page).evaluate((el) => el.getBoundingClientRect().width);
      expect(narrower, 'at 768 the details lie over the calendar: the head keeps the window').toBeGreaterThan(700);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
    test.info().annotations.push({ type: 'Kopf-Stufen (M Monat, A/T Text der Anlege-Knöpfe, Z Text des Modus, L/l Ablage mit/ohne Text, N Navigation im Kopf)', description: traces.join(' · ') });
    expect(findings, 'the head never overflows').toEqual([]);
    // beside the details in the flow the head is the window minus the panel (areaWidth), and it yields more than without them
    expect(traces.some((t) => t.startsWith('Details')), 'the sweep with details ran').toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// Rework r13-gk2 (R13-GK2-G1, R13-GK2-G2; Robin N187 „was ist, wenn das Seitenmenü offen ist“): the head beside a details overlay
// (768 to 1327 px: the panel lies over the calendar) – what steers the view stays whole beside the overlay (tray button, both
// switches, the title), what creates and pages steps back while it stands; never a word or a segment cut by the overlay's edge.
// The picture of the specification: docs/runde13/n187/attrappe/k-1024-dunkel-seitenleiste.png. And one width shows one head,
// whatever the way there (the hysteresis ends once the width stands).
// ---------------------------------------------------------------------------------------------------------------------------

const detailsOverlay = (page: Page) => page.locator(`${SCENE} [data-overlay="details"]`).first();

/** Opens the details of the first item of the shown week: a press on it shows its card, „Details“ there opens the panel. */
async function openCalendarDetails(page: Page): Promise<void> {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  const item = page.locator(`${CUR} [data-itemid][data-calhover]`).first();
  // r13-gk5: at its left part – from 768 px the axis is wider (K3), the narrower column puts the chip's done mark in its middle
  if (touch) await item.tap({ position: { x: 10, y: 8 } });
  else await item.click({ position: { x: 10, y: 8 } });
  const card = page.locator(`${SCENE} [data-detailcard]`).first();
  await expect(card).toBeVisible();
  const details = card.getByRole('button', { name: 'Details', exact: true });
  if (touch) await details.tap();
  else await details.click();
  await expect(page.locator(`${SCENE} [data-panel="details"], ${SCENE} [data-overlay="details"]`).first()).toBeVisible();
}

/** The head once its width stands: the level of a fresh head counts 200 ms after the last change (useHeadLevel), then two equal readings. */
async function settledHead(page: Page): Promise<HeadMeasure> {
  await page.waitForTimeout(350);
  let last = '';
  let m = await measureHead(page);
  await expect
    .poll(
      async () => {
        m = await measureHead(page);
        const now = JSON.stringify(m.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)]));
        const still = now === last;
        last = now;
        return still;
      },
      { message: 'the head stands' },
    )
    .toBe(true);
  return m;
}

/**
 * r13-gk5 (R7-E6 c, the reverse of R13-GK2-G1): every surface of the head stands wholly beside the overlay – 8 px before it (right)
 * or the head's 16 px after it (left); the place group (title, week control) stays, the create buttons have stepped back, the
 * switches stand at the overlay's edge or have stepped back too (`switches`: how many of them stand).
 */
/** How many switches stand beside the overlay (r14-ka2 Nachbesserung: the view switch alone, `views`). */
const switchesOf = (b: HeadBesideForm): 0 | 1 | 2 => (b.show === 'none' ? 0 : b.show === 'views' ? 1 : 2);

async function expectHeadBeside(page: Page, m: HeadMeasure, side: 'right' | 'left', what: string, switches: 0 | 1 | 2): Promise<void> {
  const o = await boxOf(detailsOverlay(page));
  expect(m.bad, `${what}: no finding in the head`).toEqual([]);
  for (const p of m.parts) {
    if (side === 'right') expect(p.right, `${what}: „${p.name}“ ends before the overlay (${o.x})`).toBeLessThanOrEqual(o.x - 7.5);
    else expect(p.left, `${what}: „${p.name}“ starts after the overlay (${o.x + o.width})`).toBeGreaterThanOrEqual(o.x + o.width + 15.5);
  }
  for (const name of ['Aufgabe anlegen', 'Termin anlegen']) await expect(head(page).getByRole('button', { name, exact: true }), `${what}: ${name}`).toHaveCount(0);
  // (r14-ka2 Nachbesserung: the week control's jump stays – in the control, or alone at level 6 of the touch)
  await expect(head(page).getByRole('button', { name: /^(Zur aktuellen KW|Zu heute)$/ }), `${what}: the week control stays`).toHaveCount(1);
  await expect(head(page).locator('[data-segmented="quiet"]'), `${what}: switches`).toHaveCount(switches);
}

test.describe('Kalenderkopf neben der überlagernden Details-Leiste (Maus 1024 × 768)', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  for (const side of ['right', 'left'] as const) {
    test(`Details ${side === 'right' ? 'rechts' : 'links'}: Titel und Wochenwechsel behalten Stufe (und rechts ihre Lage), die Umschalter rücken an die Leiste (Raster als Symbolpaar), Anlegen tritt zurück; mit dem Schließen alles wieder auf seinen Pixeln`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      if (side === 'left') await panelSideSwitch(page, { calendar: 'left' });
      await gotoReady(page, '/calendar');
      const before = await settledHead(page);
      // level 2 at 1024: the month short, both create buttons as symbols, the mode switch in words, the week control in the head;
      // r14-ka2 (E15, L-78): the week leaves 105 px a day beside a bar – the tray is the drawer, its handle stands first in the head
      expect(headTrace(before), 'at rest').toBe('---ZLN');
      const count = Number(/(\d+) offen$/.exec((await head(page).locator('[data-trayhandle]').getAttribute('aria-label')) ?? '')?.[1] ?? 0);
      await openCalendarDetails(page);
      await expect.poll(async () => Math.round((await boxOf(detailsOverlay(page))).x), { message: 'the overlay stands at its edge' }).toBe(side === 'right' ? 1024 - OVERLAY : 0);
      const m = await settledHead(page);
      const seen = JSON.stringify(m.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)]));
      test.info().annotations.push({ type: `Kopf 1024 Details ${side}`, description: seen });
      const level = calendarHeadLevel({ areaWidth: 1024, touch: false, handle: count });
      expect(level, 'the level does not change with the overlay').toBe(2);
      // Nachbesserung r14-ka2 (R14-KA2-G1, B7; G5 „Kontextfest“): with the handle in the place group the week control shows its
      // middle as the symbol (title and handle stay on their pixels). r14-sl1 (E17, L-78): beside the 384-px overlay (640 px) only the
      // view switch keeps its room – the mode switch steps back into the menu „Ansicht“ (beside 320 px, 704: both as symbols)
      const beside = headBeside({ areaWidth: 1024, touch: false, handle: count, cover: OVERLAY }, level);
      expect(beside, 'beside 640 px with the handle: the week control as its symbol, the view switch alone').toEqual({ show: 'views', navText: false, chevron: true });
      await expectHeadBeside(page, m, side, `1024 ${side}`, switchesOf(beside));
      expect(headTrace(m), seen).toBe('----LN');
      await expect(nav(page).getByText('Aktuelle KW', { exact: true }), 'the week control’s middle as its symbol').toHaveCount(0);
      await expect(title(page)).toContainText('KW 41');
      await expect(title(page)).toContainText('Okt');
      // right: title and week control on their pixels (Δ 0); left: beside the overlay by its width
      const shift = side === 'right' ? 0 : OVERLAY;
      const at = (ms: HeadMeasure, name: RegExp) => ms.parts.find((p) => name.test(p.name))!;
      for (const name of [/^Woche oder Tag wählen/, /^Navigation$/]) expect(Math.round(at(m, name).left - shift), `${name}`).toBe(Math.round(at(before, name).left));
      await shot(page, `1024-details-${side === 'right' ? 'rechts' : 'links'}`, { x: 0, y: 0, width: 1024, height: 130 });
      // (r14-ka2 Nachbesserung: the switches stand beside the overlay again, every control a full target)
      // (r14-sl1: beside the 384-px overlay the mode switch stands in the menu „Ansicht“ – only the view switch's targets in the head)
      const shownSwitches = beside.show === 'views' ? ['Tag', '3 Tage', 'Woche'] : ['Tag', '3 Tage', 'Woche', 'Zeitbereiche anzeigen', 'Stunden anzeigen'];
      for (const name of shownSwitches) await expectTouchZiel(head(page).getByRole('button', { name, exact: true }), 30, { name: `1024 ${side}: ${name}` });
      await expectTouchZiel(head(page).locator('[data-trayhandle]'), 30, { name: `1024 ${side}: Ablage-Knopf` });
      await expectTouchZiel(title(page), 34, { name: `1024 ${side}: Titel` });
      // closed: the create buttons are back, everything on its pixels
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(detailsOverlay(page)).toHaveCount(0);
      const after = await settledHead(page);
      expect(after.bad).toEqual([]);
      expect(headTrace(after)).toBe('---ZLN');
      expect(after.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)]), 'every surface back on its pixels').toEqual(before.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)]));
    });
  }
});

// r14-bf (Auftrag runde14-1.1-marke-1 Paket BF requirement 2, P05): the title's small arrow goes before „Tag | 3 Tage | Woche“ does,
// and what does not stand whole beside a very wide panel is not shown.
test.describe('Kalenderkopf neben den Details: erst der Pfeil am Monat, dann der Umschalter (iPad quer)', { tag: ['@ipad', '@kalender'] }, () => {
  test('1180 × 820, Details rechts: „Tag | 3 Tage | Woche“ steht ganz, ohne den Pfeil am Monat; der Titel öffnet weiter', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/calendar');
    await settledHead(page);
    const arrow = title(page).locator('svg');
    await expect(arrow, 'without the details: the arrow').toHaveCount(1);
    await openCalendarDetails(page);
    await expect.poll(async () => Math.round((await boxOf(detailsOverlay(page))).x), { message: 'the overlay stands at its edge' }).toBe(1180 - OVERLAY);
    const m = await settledHead(page);
    await expectHeadBeside(page, m, 'right', '1180 quer', 1);
    for (const name of ['Tag', '3 Tage', 'Woche']) {
      await expectTouchZiel(head(page).getByRole('button', { name, exact: true }), 44, { name: `1180 quer: ${name}` });
      await expectLesbar(head(page).getByText(name, { exact: true }), { name: `1180 quer: ${name}` });
    }
    await expect(arrow, 'the arrow gave way').toHaveCount(0);
    await title(page).tap();
    await expect(dialog(page), 'the title opens the week choice all the same').toBeVisible();
  });
});

test.describe('Kalenderkopf neben den Details: nichts halb (Maus 1024, jede Leistenbreite)', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 1024, height: 768 } });
  test('von der schmalsten bis zur breitesten Leiste steht jeder gezeigte Knopf ganz daneben', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await openCalendarDetails(page);
    await settledHead(page);
    const edge = page.locator(`${SCENE} [data-paneledge="details"]`).first();
    const seen: string[] = [];
    // narrow, wide and the most (every width in between: Vitest calendarHead)
    const steps: [string, () => Promise<void>][] = [
      ['Home', () => edge.focus().then(() => page.keyboard.press('Home'))],
      ['Leiste breiter', () => detailsOverlay(page).getByRole('button', { name: 'Leiste breiter', exact: true }).click()],
      ['End', () => edge.focus().then(() => page.keyboard.press('End'))],
    ];
    for (const [step, run] of steps) {
      await run();
      let width = -1;
      await expect
        .poll(async () => {
          const last = width;
          width = (await boxOf(detailsOverlay(page))).width;
          return width === last;
        }, { message: `${step}: the panel stands` })
        .toBe(true);
      const m = await settledHead(page);
      const o = await boxOf(detailsOverlay(page));
      for (const p of m.parts) expect(p.right, `panel ${Math.round(o.width)}: „${p.name}“ ends before it`).toBeLessThanOrEqual(o.x + 0.5);
      // the title is whole too: its text ends before the panel
      const t = await title(page).evaluateAll((els) => els.map((el) => Math.max(...[...el.querySelectorAll('[dir="auto"]')].map((e) => e.getBoundingClientRect().right))));
      for (const right of t) expect(right, `panel ${Math.round(o.width)}: the title's text`).toBeLessThanOrEqual(o.x);
      seen.push(`${Math.round(o.width)}: ${m.parts.map((p) => p.name).join(' · ')}`);
    }
    test.info().annotations.push({ type: 'Leistenbreiten', description: seen.join(' | ') });
    expect(new Set(seen.map((s) => s.split(':')[0])).size, `three widths were seen: ${seen.join(' | ')}`).toBe(3);
    expect(seen[0], 'the narrowest shows the view switch').toContain('Tag');
    await expect(nav(page), 'beside the widest no week control').toHaveCount(0);
  });
});

test.describe('Kalenderkopf: eine Breite, ein Kopf (Maus 1440)', { tag: ['@desktop', '@kalender'] }, () => {
  // R13-GK2-G2: after 1536 → 1440 px beside the details both create buttons stayed symbols beside 155 px of empty room – the
  // head had passed a narrower width, and the richer level came back only 16 px above its threshold (the hysteresis), never at
  // the width itself. The case: a window whose head lies 4 px above the threshold of „both create buttons with their words“,
  // reached from a narrower one – once the width stands, the head shows what a fresh head shows there.
  test('aus einem schmaleren Fenster in eine Breite knapp über der Schwelle: steht die Breite, zeigt der Kopf beide Anlege-Knöpfe mit Text wie frisch aufgebaut (keine Stufe bleibt hängen)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // the tray shut: its handle stands in the head (the tightest wide head; r13-gk5: the week control is always in the head)
    await trayButton(page).click();
    await expect(head(page).locator('[data-trayhandle]')).toBeVisible();
    const input = { touch: false, handle: 4 };
    await openCalendarDetails(page);
    // beside the details in the flow the head is the window minus the panel (r14-sl1, E17: its narrow stage, 384 px from 1024 to
    // 1679 px; überholt: 24 % of the window)
    const areaOf = (w: number) => w - PANEL_STAGE_WIDTHS.medium.narrow;
    // r13-gk5: both create buttons keep their words up to level 1 (the month short), level 2 shows them as symbols
    const threshold = calendarHeadNeed(input, 1) + HEAD_RESERVE;
    let width = 1328;
    while (areaOf(width) < threshold + 4) width++;
    const area = areaOf(width);
    expect(calendarHeadLevel({ ...input, areaWidth: area }), `a fresh head at ${width} px (${area} px beside the details)`).toBe(1);
    expect(calendarHeadLevel({ ...input, areaWidth: area }, 2), 'on the way up the hysteresis holds the level before').toBe(2);
    // the narrower window stays at 1328 px or more, so the details still stand beside the calendar in the flow
    const narrowW = Math.max(1328, width - 80);
    expect(areaOf(narrowW), 'the narrower window lies below the threshold').toBeLessThan(threshold);
    await page.setViewportSize({ width: narrowW, height: 900 });
    await expect.poll(async () => Math.round((await boxOf(head(page))).width), { message: 'the details stand beside the calendar' }).toBe(areaOf(narrowW));
    const narrow = await settledHead(page);
    expect(headTrace(narrow).slice(1, 3), `${narrowW} px: both create buttons as symbols`).toBe('--');
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => Math.round((await boxOf(head(page))).width)).toBe(area);
    await expect.poll(async () => headTrace(await measureHead(page)), { message: `${width} px: the head of a fresh build once the width stands` }).toBe('-ATZLN');
    // the month's short name at level 1 (K7: never gone)
    await expect(title(page)).toContainText('Okt');
    const back = await settledHead(page);
    expect(back.bad).toEqual([]);
    test.info().annotations.push({ type: 'eine Breite, ein Kopf', description: `Fenster ${width} px, Kopf ${area} px, Schwelle ${threshold.toFixed(1)}; ${headTrace(narrow)} → ${headTrace(back)}` });
    // and back down: it yields at once
    await page.setViewportSize({ width: narrowW, height: 900 });
    await expect.poll(async () => headTrace(await measureHead(page)).slice(1, 3)).toBe('--');
  });
});

test.describe('Kalenderkopf am iPad (Touch) neben der überlagernden Details-Leiste', { tag: ['@ipad', '@kalender'] }, () => {
  // R13-GK2-G1: at 820 px the head ended in „Zeitbereiche | Stunden  KW“ under the overlay; on the left its edge cut „…iche“
  for (const side of ['right', 'left'] as const) {
    // r13-gk5 (R7-E6 c): beside the 320-px overlay of an upright iPad the title and the week control keep their level and stand
    // whole; the switches find no room (500 px beside the overlay, `headBeside` 'none') and step back with the create buttons (the
    // keys 1, 3, 7 still choose the view; closing the overlay brings them back). Überholt durch N195: „beide Umschalter und der
    // Titel stehen ganz neben der Leiste“ (r13-gk2, R13-GK2-G1)
    test(`Details ${side === 'right' ? 'rechts' : 'links'} bei 820, 768 und 834 px: Titel und Wochenwechsel stehen ganz neben der Leiste – lesbar, volle 44-px-Ziele; das schwebende Paar legt weiter an`, async ({ page }) => {
      // three widths, each settled and every target probed (the 90 s of one case are too few on the touch)
      test.setTimeout(180_000);
      if (side === 'left') await panelSideSwitch(page, { calendar: 'left' });
      await gotoReady(page, '/calendar');
      await openCalendarDetails(page);
      for (const [width, height] of [[820, 1180], [768, 1024], [834, 1194]] as const) {
        await page.setViewportSize({ width, height });
        await expect.poll(async () => Math.round((await boxOf(detailsOverlay(page))).x), { message: `${width}: the overlay stands at its edge` }).toBe(side === 'right' ? width - OVERLAY : 0);
        const m = await settledHead(page);
        const what = `${width} ${side}`;
        test.info().annotations.push({ type: `Kopf ${what}`, description: JSON.stringify(m.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)])) });
        // r14-ka2 (E15; Nachbesserung R14-KA2-B1, B2): the week leaves under 110 px a day beside a bar at 820, 768 and 834 – the
        // drawer, its handle first in the head (the head's rule reckons with it)
        const bar = false;
        await expect(page.locator(`${SCENE} ${bar ? '[data-calside="open"]' : '[data-caldrawer]'}`), `${what}: the tray's place`).toHaveCount(1);
        const count = bar ? undefined : Number(/(\d+) offen$/.exec((await head(page).locator('[data-trayhandle]').getAttribute('aria-label')) ?? '')?.[1] ?? 0);
        const area = width - (bar ? sidebarWidthFor(width) : 0);
        const level = calendarHeadLevel({ areaWidth: area, touch: true, handle: count });
        const beside = headBeside({ areaWidth: area, touch: true, handle: count, cover: OVERLAY }, level);
        // Nachbesserung r14-sl1 (R14-SL1-B1): at 768 beside the 384-px overlay the title stands without its open-arrow – the place
        // group whole between its 16-px paddings (with it „Navigation“ ended 0.8 px in the right padding); 820 and 834 keep it
        expect(beside.chevron, `${what}: the title's open-arrow`).toBe(width !== 768);
        await expectHeadBeside(page, m, side, what, switchesOf(beside));
        for (const p of m.parts) expect(Math.round(p.height), `${what}: „${p.name}“`).toBe(44);
        // readable and reachable: nothing cut, every control the top element at its centre (A8)
        await expectLesbar(head(page).getByText('KW 41', { exact: true }), { name: `${what}: KW 41` });
        // (level 6 at the touch: the week control without its arrows, as on the phone)
        const navNames = level < 6 ? ['Woche zurück', 'Zur aktuellen KW', 'Woche vor'] : ['Zur aktuellen KW'];
        for (const name of navNames) await expectTouchZiel(head(page).getByRole('button', { name, exact: true }), 44, { name: `${what}: ${name}` });
        await expectTouchZiel(title(page), 44, { name: `${what}: Titel` });
        // creating stays at hand: the floating pair stands beside the overlay
        const pair = await boxOf(page.locator(`${SCENE} [data-createfab="pair"]`).first());
        const o = await boxOf(detailsOverlay(page));
        expect(side === 'right' ? pair.x + pair.width <= o.x : pair.x >= o.x + o.width, `${what}: the floating pair beside the overlay`).toBe(true);
      }
    });
  }
});

// R13-GK2-B7 (Robin N187 „was ist, wenn das Seitenmenü offen ist“; D11): beside the overlay the head stands in a place of its own
// (left of it, or shifted right of it, R7-E6 c). A real press – held, not Playwright's 0-ms click – closed the overlay at the press,
// the head moved back under the pointer and the press did nothing. The head now keeps the overlay (InspectorOverlay KEEP_OPEN):
// its control acts, the details stay.

/** A real press on `target`, held until the head stands (two equal readings of its parts, at least 100 ms). */
async function heldHeadPress(page: Page, target: Locator): Promise<void> {
  const b = await boxOf(target);
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
  let last = '';
  const still = () =>
    expect
      .poll(
        async () => {
          const now = JSON.stringify(await head(page).locator('[role="button"], button').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().x))));
          const same = now === last;
          last = now;
          return same;
        },
        { message: 'the head stands while the press is held' },
      )
      .toBe(true);
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
    await still();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await still();
    await page.mouse.up();
  }
}

/** R13-GK2-B7: beside the open overlay a held press on the week control, the title and (where it stands) the mode switch acts. */
async function expectHeadActsBesideDetails(page: Page, side: 'right' | 'left', width: number, bar: boolean): Promise<void> {
  if (side === 'left') await panelSideSwitch(page, { calendar: 'left' });
  await gotoReady(page, '/calendar');
  // Nachbesserung r14-ka2 (R14-KA2-B1): the tray's place by E15 – waited for, never counted once
  await expect(page.locator(`${SCENE} ${bar ? '[data-calside="open"]' : '[data-caldrawer]'}`), bar ? 'the bar beside the week' : 'the drawer').toHaveCount(1);
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
  const count = bar ? undefined : Number(/(\d+) offen$/.exec((await head(page).locator('[data-trayhandle]').getAttribute('aria-label')) ?? '')?.[1] ?? 0);
  await openCalendarDetails(page);
  await expect.poll(async () => Math.round((await boxOf(detailsOverlay(page))).x), { message: 'the overlay stands at its edge' }).toBe(side === 'right' ? width - OVERLAY : 0);
  await settledHead(page);
  await heldHeadPress(page, head(page).getByRole('button', { name: 'Woche vor', exact: true }));
  await expect(title(page), '„Woche vor“ beside the overlay pages').toContainText('KW 42');
  await expect(detailsOverlay(page), 'the details stay').toHaveAttribute('data-overlaystate', 'open');
  // the mode switch beside the overlay by the head's rule (core/layout/calendarHead headBeside; the head begins after the bar)
  const area = width - (bar ? sidebarWidthFor(width) : 0);
  const level = calendarHeadLevel({ areaWidth: area, touch, handle: count });
  const cover = side === 'right' ? OVERLAY : Math.max(0, OVERLAY - (bar ? sidebarWidthFor(width) : 0));
  const besideNow = headBeside({ areaWidth: area, touch, handle: count, cover }, level);
  const hours = kalenderModusKnopf(page, 'Stunden');
  if (besideNow.show === 'switches' || besideNow.show === 'pair') {
    await heldHeadPress(page, hours);
    await expect(hours, 'the mode switch beside the overlay switches').toHaveAttribute('aria-pressed', 'true');
  } else await expect(head(page).getByRole('button', { name: 'Stunden anzeigen', exact: true }), 'no mode switch in the head (it stands in the menu „Ansicht“)').toHaveCount(0);
  await heldHeadPress(page, title(page));
  await expect(dialog(page), 'the title beside the overlay opens the week choice').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(detailsOverlay(page)).toHaveAttribute('data-overlaystate', 'open');
}

test.describe('Kalenderkopf neben der überlagernden Leiste: ein gehaltener Druck wirkt (Maus 960)', { tag: ['@desktop', '@kalender'] }, () => {
  test.use({ viewport: { width: 960, height: 768 } });
  for (const side of ['right', 'left'] as const) {
    test(`Details ${side === 'right' ? 'rechts' : 'links'}: „Woche vor“, Modus und Titel wirken mit gehaltenem Druck, die Leiste bleibt (R13-GK2-B7)`, async ({ page }) => {
      // (r14-ka2, E15: the week keeps 96 px a day beside a bar at 960 – the tray is the drawer, its handle in the head)
      await expectHeadActsBesideDetails(page, side, 960, false);
    });
  }
});

test.describe('Kalenderkopf neben der überlagernden Leiste: ein gehaltener Tipp wirkt (Touch 820)', { tag: ['@ipad', '@kalender'] }, () => {
  for (const side of ['right', 'left'] as const) {
    test(`Details ${side === 'right' ? 'rechts' : 'links'}: „Woche vor“ und Titel wirken mit gehaltenem Tipp, die Leiste bleibt (R13-GK2-B7)`, async ({ page }) => {
      await expectHeadActsBesideDetails(page, side, 820, false);
    });
  }
});

test.describe('Kalenderkopf am iPad (Touch): Größen, Lesbarkeit, Enge', { tag: ['@ipad', '@kalender'] }, () => {
  test('820 hoch: Kopf 61 px, alle Flächen 44 px und volle Ziele; beide Umschalter gleich; Texte ganz lesbar; beide Anlege-Knöpfe gleich (Text oder Symbol)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    expect(Math.round((await boxOf(head(page))).height), 'the head: 60 px and its hairline').toBe(61);
    const m = await measureHead(page);
    expect(m.bad).toEqual([]);
    for (const p of m.parts) expect(Math.round(p.height), `„${p.name}“`).toBe(44);
    const switches = head(page).locator('[data-segmented="quiet"]');
    await expect(switches).toHaveCount(2);
    expect(Math.round((await boxOf(switches.nth(0))).height)).toBe(Math.round((await boxOf(switches.nth(1))).height));
    // r14-ka2 (E15, requirement 2; L-78): the tray is the drawer at 820 – its handle stands first in the head, a full 44-px target
    // (überholt: „no handle at 820 … the tray lies as a band under the head“)
    await expect(head(page).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ })).toHaveCount(1);
    await expectTouchZiel(head(page).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }), 44, { name: 'Ablage-Knopf' });
    // A8: every control of the head is a full touch target
    const names = ['Tag', '3 Tage', 'Woche', 'Zeitbereiche anzeigen', 'Stunden anzeigen', 'Woche zurück', 'Zur aktuellen KW', 'Woche vor'];
    for (const name of names) await expectTouchZiel(head(page).getByRole('button', { name, exact: true }), 44, { name });
    await expectTouchZiel(title(page), 44, { name: 'Titel' });
    // r14-ka2 (E15, L-78; Attrappe A `kalender-A-Z1ablage-820x1180`): the handle stands first in the head – the head's rule decides
    // with it whether the mode switch keeps its words (the mock: the pair of symbols)
    const count = Number(/(\d+) offen$/.exec((await head(page).locator('[data-trayhandle]').getAttribute('aria-label')) ?? '')?.[1] ?? 0);
    const modeText = calendarHeadLevel({ areaWidth: 820, touch: true, handle: count }) < 4;
    // readable: nothing cut, no word split (one line each)
    for (const label of ['Tag', '3 Tage', 'Woche', ...(modeText ? ['Zeitbereiche', 'Stunden'] : []), 'KW 41']) await expectLesbar(head(page).getByText(label, { exact: true }), { name: label });
    // r13-gk5 (K9, Anf. 3): at the touch the create buttons go first (the floating pair creates) – at 820 none in the head; no text
    // button beside a symbol one. Überholt durch N195: „+ Aufgabe“ and „Termin“ with their words at 820 (r13-gk3)
    expect(headTrace(m).slice(1, 5), 'Zeitbereiche at 820: no create buttons, the mode by the rule, the handle').toBe(`--${modeText ? 'Z' : '-'}L`);
    for (const name of ['Aufgabe anlegen', 'Termin anlegen']) await expect(head(page).getByRole('button', { name, exact: true })).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-createfab="pair"]`).first()).toBeVisible();
    // in Stunden the same head – nothing jumps when the mode changes
    const rest = m.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)]);
    await kalenderModus(page, 'Stunden');
    await settleHead(page);
    const hours = await measureHead(page);
    expect(hours.bad).toEqual([]);
    expect(hours.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)]), 'Stunden: every surface on its pixels').toEqual(rest);
    await kalenderModus(page, 'Zeitbereiche');
    // 1180 quer – r14-ka2 (E15, L-78): the bar beside (127 px a day), its head in the calendar's head: „Ablage einklappen“ a full
    // target, „Ablage · n offen“ readable (überholt: „no tray bar below 1280: the row's own arrow“)
    await page.setViewportSize({ width: 1180, height: 820 });
    await settleHead(page);
    const wide = await measureHead(page);
    expect(wide.bad).toEqual([]);
    const sideHead = page.locator(`${SCENE} [data-calsidehead]`);
    await expectTouchZiel(sideHead.getByRole('button', { name: 'Ablage einklappen', exact: true }), 44, { name: 'Ablage' });
    await expectLesbar(sideHead.getByText(/^Ablage/).first(), { name: 'Ablage · n offen' });
  });

  // Nachbesserung r14-ka2 (R14-KA2-B2; Robin N222 „brutale Schlitzer … nicht robust in jedem Format“, N224 „grundlegende
  // Kompatibilität“): beside the open bar (E15: „Tag“ and „3 Tage“ at 820 and 780) the head ran 32 to 72 px over the window's
  // edge, „Stunden anzeigen“ cut or out of reach. The head's levels reckon with the bar's width: at the touch the week control
  // without its arrows (level 6, as on the phone), then the mode switch into the menu „Ansicht“ (level 7) – nothing cut, nothing
  // lost.
  test('neben der offenen Leiste (E15) bleibt der Kopf im Fenster: 820 × 1180 und 780 × 820 in Tag, 3 Tage und Woche; fehlt der Platz für Zeitbereiche | Stunden, steht es im Menü „Ansicht“', async ({ page }) => {
    test.setTimeout(120_000);
    for (const [width, height] of [[820, 1180], [780, 820]] as const) {
      await page.setViewportSize({ width, height });
      await gotoReady(page, '/calendar');
      for (const view of ['Tag', '3 Tage', 'Woche'] as const) {
        const what = `${width} ${view}`;
        await head(page).getByRole('button', { name: view, exact: true }).tap();
        // E15: a day of „Tag“ and „3 Tage“ keeps 110 px beside the bar, the week does not (the drawer)
        const bar = view !== 'Woche';
        await expect(page.locator(`${SCENE} ${bar ? '[data-calside="open"]' : '[data-caldrawer]'}`), `${what}: the tray's place`).toHaveCount(1);
        await page.waitForTimeout(400);
        await settleHead(page);
        const m = await measureHead(page);
        test.info().annotations.push({ type: `Kopf ${what}`, description: JSON.stringify(m.parts.map((p) => [p.name, Math.round(p.left), Math.round(p.right)])) });
        expect(m.bad, `${what}: nothing over the edge, nothing overlapping`).toEqual([]);
        const scroll = await head(page).evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(scroll, `${what}: the head does not scroll`).toBeLessThanOrEqual(0);
        for (const p of m.parts) expect(p.right, `${what}: „${p.name}“ inside the window`).toBeLessThanOrEqual(width - 15.5);
        for (const p of m.parts) expect(Math.round(p.height), `${what}: „${p.name}“ a full target`).toBe(44);
        const count = bar ? undefined : Number(/(\d+) offen$/.exec((await head(page).locator('[data-trayhandle]').getAttribute('aria-label')) ?? '')?.[1] ?? 0);
        const level = calendarHeadLevel({ areaWidth: width - (bar ? sidebarWidthFor(width) : 0), touch: true, handle: count });
        const modes = headParts(level, true).modes;
        await expect(head(page).getByRole('button', { name: 'Stunden anzeigen', exact: true }), `${what}: the mode switch by the head's level ${level}`).toHaveCount(modes ? 1 : 0);
        await expect(head(page).getByRole('button', { name: view, exact: true }), `${what}: the view switch stays`).toHaveAttribute('aria-pressed', 'true');
        if (!modes) {
          // the mode switch in the menu „Ansicht“ – reachable as on the phone, it switches the grid
          const menu = await ansichtMenue(page);
          await expect(menu.getByRole('menuitemradio', { name: 'Stunden anzeigen' }), `${what}: „Stunden“ in the menu`).toBeVisible();
          // R14-KA2-B8 (N222 „brutale Schlitzer“): the row's name whole – the menu that carries „Raster“ is as wide as the phone's
          await expectLesbar(menu.getByText('Raster', { exact: true }), { name: `${what}: Menüzeile „Raster“` });
          await page.keyboard.press('Escape');
          await expect(menu).toBeHidden();
        }
      }
    }
  });
});

test.describe('Kalenderkopf am Handy: Heute, KW, Tag | 3 Tage, Symbolpaar', { tag: ['@mobile', '@kalender'] }, () => {
  // r13-gk5 (N198 in every width, R7-E6 d): the title first, then „Heute“. Überholt durch N195: [Heute] KW 41 (r13-gk2, SPEZ N187 §4.4)
  // r14-ka1 (E14, requirement 5; L-78): [Tag | 3 Tage | Woche] on the phone, the start with 3 days; the pair Zeitbereiche | Stunden
  // yields first (390, 360) and stands as the row „Raster“ in the menu „Ansicht“. Until then: [Tag | 3 Tage] and the pair of symbols
  test('390 und 360: KW 41 [Heute] … [Tag | 3 Tage | Woche]; ohne ‹ ›; alles 44 px; Zeitbereiche | Stunden im Menü „Ansicht“', async ({ page }) => {
    await gotoReady(page, '/calendar');
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      await settleHead(page);
      expect(Math.round((await boxOf(head(page))).height), `${width}: 56 px and the hairline`).toBe(57);
      const m = await measureHead(page);
      expect(m.bad, `${width}`).toEqual([]);
      // three surfaces: the title, Heute, the view switch with its three words
      expect(m.parts.length, `${width}: three surfaces`).toBe(3);
      // r14-gf17 (GF17 requirement 7): the phone starts with three days – the jump goes to today and is named so
      expect(m.parts.slice(0, 2).map((p) => p.name), `${width}`).toEqual(['Woche oder Tag wählen: KW 41', 'Zu heute']);
      expect(m.parts[2].text, `${width}`).toEqual('Tag3 TageWoche');
      for (const p of m.parts) expect(Math.round(p.height), `${width} „${p.name}“`).toBeGreaterThanOrEqual(44);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await settleHead(page);
    // no arrows on the phone (R5-E6): the swipe and the title's jump page; „Heute“ stays
    for (const name of ['Tag zurück', 'Tag vor', '3 Tage zurück', '3 Tage vor']) await expect(page.locator(SCENE).getByRole('button', { name, exact: true })).toHaveCount(0);
    const today = head(page).getByRole('button', { name: 'Zu heute', exact: true });
    await expectTouchZiel(today, 44, { name: 'Heute' });
    for (const name of ['Tag', '3 Tage', 'Woche']) await expectTouchZiel(head(page).getByRole('button', { name, exact: true }), 44, { name });
    await expectTouchZiel(title(page), 44, { name: 'Titel' });
    for (const label of ['Tag', '3 Tage', 'Woche', 'KW 41']) await expectLesbar(head(page).getByText(label, { exact: true }), { name: label });
    // the pair is not in the head; the menu's first row „Raster“ shows the CURRENT state and switches
    await expect(head(page).getByRole('button', { name: 'Stunden anzeigen', exact: true })).toHaveCount(0);
    expect(await kalenderModusJetzt(page)).toBe('Zeitbereiche');
    await kalenderModus(page, 'Stunden');
    expect(await kalenderModusJetzt(page)).toBe('Stunden');
    // r13-gk3 (SPEZ §3.2): „Zeitbereiche bearbeiten …“ is the last row of the menu „Ansicht“ on the phone too – only in Zeitbereiche
    // (überholt: the top bar's one page action, in Stunden without a press)
    await expect(topBar(page).getByRole('button', { name: 'Zeitbereiche bearbeiten', exact: true })).toHaveCount(0);
    const menu = await ansichtMenue(page);
    await expect(menu.getByRole('menuitem', { name: 'Zeitbereiche bearbeiten …' }), 'in Stunden no row').toHaveCount(0);
    await expectTouchZiel(menu.getByRole('menuitemradio', { name: 'Zeitbereiche anzeigen', exact: true }), 44, { name: 'Raster: Zeitbereiche' });
    await page.keyboard.press('Escape');
    await kalenderModus(page, 'Zeitbereiche');
    await ansichtMenue(page, 'Zeitbereiche bearbeiten');
    await expect(page.getByRole('dialog', { name: 'Zeitbereiche', exact: true })).toBeVisible();
    // „Heute“ leads back after a jump (day view): swipe is the phone's paging, here the title's jump
    await page.keyboard.press('Escape');
    await head(page).getByRole('button', { name: 'Tag', exact: true }).tap();
    await openMonth(page, 'tap');
    await dayCell(page, '2026-10-20').tap();
    await expect.poll(() => shownDays(page)).toEqual(['Di 20']);
    await today.tap();
    await expect.poll(() => shownDays(page)).toEqual(['Fr 9']);
  });

  // R13-GK5-G5 (G5 „in jeder Breite gleich richtig“): with the tray on the week before, the band's chip pushed its head to
  // „Ablage · 4 …“ – the count cut off in just the state where it counts. On the phone the chip says „KW 40 ✕“ (its name keeps the
  // word), „Ablage · n offen“ stands whole beside it.
  // r14-ka2 (E15, L-78): the tray is the drawer on the phone – „Ablage · n offen“ and „⋯“ in its head, the chip under it
  // (überholt: „the band's chip … beside it“)
  test('390 und 360, Ablage auf der Vorwoche: „Ablage · n offen“ ganz, der Chip „KW 40“ mit 44-px-Ziel, nichts läuft über', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await trayButton(page).tap();
    const band = page.locator(`${SCENE} [data-caldrawer="open"]`);
    await expect(band).toHaveCount(1);
    await page.waitForTimeout(400);
    await band.getByRole('button', { name: /^Woche der Ablage: / }).tap();
    await page.getByRole('menu', { name: 'Ablage zeigt' }).getByRole('menuitemradio', { name: 'Ablage: Vorwoche' }).tap();
    const chip = band.getByRole('button', { name: /^Vorwoche · KW 40/ });
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText('KW 40');
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      await page.waitForTimeout(300);
      const label = band.getByText(/^Ablage · \d+ offen$/);
      await expectLesbar(label, { name: `${width}: Ablage · n offen` });
      await expectTouchZiel(chip, 44, { name: `${width}: Chip` });
      const more = await boxOf(band.getByRole('button', { name: /^Woche der Ablage: / }));
      const d = await boxOf(band);
      expect(more.x + more.width, `${width}: „⋯“ inside the drawer`).toBeLessThanOrEqual(d.x + d.width);
      const c = await boxOf(chip);
      expect(c.x + c.width, `${width}: the chip inside the drawer`).toBeLessThanOrEqual(d.x + d.width);
    }
    await chip.tap();
    await expect(chip).toHaveCount(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// r13-gk5 (Robin N195, N198; docs/runde13/n195/SPEZ-N195.md §5, §7, §11 N2, N6 to N8; Auftrag runde13-release-1.0 Paket GK5,
// Abnahmen in Zahlen): the head in Robin's order [▯ 4] KW … ▾ [‹ │ ▣ Aktuelle KW │ ›] ⟷ [Tag | 3 Tage | Woche] 12 [Zeitbereiche |
// Stunden] 24 [+ Aufgabe] 8 [Termin]; nothing moves when the view, the mode, the tray or the month changes; the bar's head as high
// as the calendar's; „Ablage einklappen“ and the handle at one edge; every tray row from x 16; the tray's week behind „⋯“; one
// axis for both views.
// ---------------------------------------------------------------------------------------------------------------------------

interface HeadPart {
  name: string;
  left: number;
  right: number;
  top: number;
  height: number;
}

/** The head's controls by their role, left to right (rounded to 0.1 px). */
async function headOrder(page: Page): Promise<HeadPart[]> {
  return head(page).evaluate((row) => {
    const main = row.querySelector<HTMLElement>(':scope > [data-calheadmain]') ?? row;
    const pick: [string, Element | null | undefined][] = [
      ['handle', main.querySelector('[data-trayhandle]')],
      ['title', main.querySelector('[aria-label^="Woche oder Tag wählen"]')],
      ['nav', main.querySelector('[aria-label="Navigation"]')],
      ['views', main.querySelectorAll('[data-segmented]')[0]],
      ['modes', main.querySelectorAll('[data-segmented]')[1]],
      ['task', main.querySelector('[aria-label="Aufgabe anlegen"]')],
      ['event', main.querySelector('[aria-label="Termin anlegen"]')],
    ];
    const round = (n: number) => Math.round(n * 10) / 10;
    const out: HeadPart[] = [];
    for (const [name, el] of pick) {
      const b = el?.getBoundingClientRect();
      if (b && b.width > 0) out.push({ name, left: round(b.left), right: round(b.right), top: round(b.top), height: round(b.height) });
    }
    return out;
  });
}

/** The gaps the order needs: handle 8 title 8 nav ⟷ views 12 modes 24 task 8 event (± 0.5), one centre line. */
function expectOrder(parts: HeadPart[], left: number, right: number, what: string): void {
  const names = parts.map((p) => p.name);
  const want = ['handle', 'title', 'nav', 'views', 'modes', 'task', 'event'].filter((n) => names.includes(n));
  expect(names, `${what}: the order of N198`).toEqual(want);
  const gap = (a: string, b: string) => parts.find((p) => p.name === b)!.left - parts.find((p) => p.name === a)!.right;
  const near = (got: number, wanted: number, label: string) => expect(Math.abs(got - wanted), `${what}: ${label} ${got}`).toBeLessThanOrEqual(0.5);
  near(parts[0].left - left, 16, 'from the left edge');
  if (names.includes('handle')) near(gap('handle', 'title'), 8, 'handle → title');
  near(gap('title', 'nav'), 8, 'title → week control');
  expect(gap('nav', 'views'), `${what}: the free room`).toBeGreaterThanOrEqual(15.5);
  near(gap('views', 'modes'), 12, 'views → modes');
  if (names.includes('task')) {
    near(gap('modes', 'task'), 24, 'modes → create');
    near(gap('task', 'event'), 8, 'task → event');
  }
  near(right - parts[parts.length - 1].right, 16, 'to the right edge');
  const mids = parts.map((p) => p.top + p.height / 2);
  expect(Math.max(...mids) - Math.min(...mids), `${what}: one centre line`).toBeLessThanOrEqual(0.5);
}

/** Rectangles of the head's controls as a comparable list (Δ 0 after rounding to 0.1 px). */
const rects = (parts: HeadPart[], names = ['handle', 'title', 'nav', 'views', 'modes', 'task', 'event']) => parts.filter((p) => names.includes(p.name)).map((p) => `${p.name} ${p.left}–${p.right}`);

test.describe('Kalenderkopf nach N195 und N198 (Maus): Reihenfolge, Lage, Ablage-Köpfe, Wochenwahl, Achse', { tag: ['@desktop', '@kalender'] }, () => {
  test('Reihenfolge und Abstände bei 1440 (Leiste offen und zu), 1229, 1024; Lage Δ 0 über Ansicht, Zeitraum und Ablage auf ↔ zu', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await gotoReady(page, '/calendar');
    const side = async () => (await page.locator(`${SCENE} [data-calsidehead]`).boundingBox())?.width ?? 0;
    // 1440, the bar open: the head starts right of the bar (248 px)
    let parts = await headOrder(page);
    expectOrder(parts, await side(), 1440, '1440 offen');
    const open = rects(parts);
    // Zeitbereiche ↔ Stunden, Tag ↔ 3 Tage ↔ Woche: every rectangle the same (only the chosen face changes)
    await kalenderModus(page, 'Stunden');
    await settleHead(page);
    expect(rects(await headOrder(page)), 'Stunden').toEqual(open);
    for (const v of ['Tag', '3 Tage', 'Woche'] as const) {
      await viewButton(page, v).click();
      await settleHead(page);
      expect(rects(await headOrder(page)), v).toEqual(open);
    }
    await kalenderModus(page, 'Zeitbereiche');
    // the bar shut: the handle at 16, then the same order; right of the free room nothing moves
    await trayButton(page).click();
    await expect(head(page).locator('[data-trayhandle]')).toBeVisible();
    await page.waitForTimeout(450);
    parts = await headOrder(page);
    expectOrder(parts, 0, 1440, '1440 zu');
    expect(rects(parts, ['views', 'modes', 'task', 'event']), 'right of the free room').toEqual(open.filter((r) => /^(views|modes|task|event) /.test(r)));
    // r14-ka2 (E15, L-78): 1024 – the drawer over the grid open and shut changes no rectangle of the head (its handle stands first
    // and only shows its state). Überholt: „1229 und 1024: die Zeile auf und zu“ (1229 × 584 keeps the bar now, 135 px a day)
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(450);
    const closed = await headOrder(page);
    expectOrder(closed, 0, 1024, '1024 Schublade zu');
    await trayButton(page).click();
    await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
    await page.waitForTimeout(450);
    expect(rects(await headOrder(page)), '1024: Schublade offen').toEqual(rects(closed));
    await trayButton(page).click();
    await page.waitForTimeout(300);
  });

  test('Blättern über zwölf Monate und KW 1 bis 53: Wochenwechsel, Umschalter und Anlegen stehen still (fester Titelplatz), eine Stufe für alle Monate', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1229, height: 584 });
    await gotoReady(page, '/calendar');
    const first = rects(await headOrder(page), ['title', 'nav', 'views', 'modes', 'task', 'event']);
    const seen: string[] = [];
    // 60 weeks forward with the week control's ›: every month and KW 53 of 2026 (28 Dec 2026 – 3 Jan 2027), then KW 1 of 2027
    for (let i = 0; i < 60; i++) {
      const before = (await title(page).getAttribute('aria-label')) ?? '';
      await navButton(page, 'Woche vor').click();
      await expect.poll(async () => (await title(page).getAttribute('aria-label')) ?? '').not.toBe(before);
      const label = (await title(page).getAttribute('aria-label')) ?? '';
      seen.push(/KW (\d+)/.exec(label)?.[1] ?? '?');
      expect(rects(await headOrder(page), ['title', 'nav', 'views', 'modes', 'task', 'event']), `${label}: nothing moved`).toEqual(first);
    }
    expect(seen, 'KW 53 and KW 1 shown').toEqual(expect.arrayContaining(['53', '1']));
  });

  test('Kopf der Seitenleiste 57 px wie der Kalenderkopf, Unterkanten Δ 0; „Ablage einklappen“ und der Griff an derselben Kante (K5); Ablage-Zeilen bei x 16 (K10)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await gotoReady(page, '/calendar');
    const sideHead = page.locator(`${SCENE} [data-calsidehead]`);
    const cell = await boxOf(sideHead);
    const row = await boxOf(head(page));
    // the bar's head is the first cell of the head row: 56 px and the row's hairline under both, one line (bottom edges Δ 0)
    expect(Math.round(row.height), 'the head 56 + 1').toBe(57);
    expect(Math.round(cell.height), 'the bar head 56 above the shared hairline').toBe(56);
    expect(Math.abs(cell.y + cell.height + 1 - (row.y + row.height)), 'the same bottom edge').toBeLessThanOrEqual(0.5);
    const close = await boxOf(sideHead.getByRole('button', { name: 'Ablage einklappen', exact: true }));
    // R13-GK5-G3: the symbols too – the handle's where the square draws its own (before 4 px to the right: centred in its width)
    const closeIcon = await boxOf(sideHead.getByRole('button', { name: 'Ablage einklappen', exact: true }).locator('svg').first());
    // r14-ka2 (requirement 5): the filter is one selector („Alle Spalten ▾“), its left edge at 16 as the chips' was
    const filter = await boxOf(page.locator(`${SCENE} [data-calside="open"] [data-trayfilter]`));
    expect(Math.abs(filter.x - 16), 'the bar: its filter at 16').toBeLessThanOrEqual(0.5);
    await sideHead.getByRole('button', { name: 'Ablage einklappen', exact: true }).click();
    // once the bar's head cell has glided shut
    await expect.poll(async () => Math.round((await boxOf(head(page).locator('[data-trayhandle]'))).x * 10) / 10).toBe(Math.round(close.x * 10) / 10);
    const handle = await boxOf(head(page).locator('[data-trayhandle]'));
    expect(Math.abs(handle.x - close.x), `K5: close ${close.x}, handle ${handle.x}`).toBeLessThanOrEqual(0.5);
    const handleIcon = await boxOf(head(page).locator('[data-trayhandle] svg').first());
    expect(Math.abs(handleIcon.x - closeIcon.x), `G3: symbol close ${closeIcon.x}, handle ${handleIcon.x}`).toBeLessThanOrEqual(0.5);
    expect(Math.abs(handleIcon.y + handleIcon.height / 2 - (closeIcon.y + closeIcon.height / 2)), 'G3: on one middle line').toBeLessThanOrEqual(0.5);
    await expect(head(page).locator('[data-trayhandle]')).toHaveAttribute('aria-label', /^Ablage ausklappen · \d+ offen$/);
    // r14-ka2 (E15, L-78): the drawer (1024): „Ablage einklappen“ at the handle's edge (K5), its filter and its first item chip at 16.
    // Überholt: „the row (1229): its chevron, its filter and its first item chip at 16“
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(450);
    const at1024 = await boxOf(head(page).locator('[data-trayhandle]'));
    await trayButton(page).click();
    const drawer = page.locator(`${SCENE} [data-caldrawer="open"]`);
    await expect(drawer).toHaveCount(1);
    await page.waitForTimeout(450);
    const fold = await boxOf(drawer.getByRole('button', { name: 'Ablage einklappen', exact: true }));
    expect(Math.abs(fold.x - at1024.x), 'the drawer: „Ablage einklappen“ at the handle’s edge').toBeLessThanOrEqual(0.5);
    expect(Math.abs((await boxOf(drawer.locator('[data-trayfilter]'))).x - 16), 'the drawer: its filter at 16').toBeLessThanOrEqual(0.5);
    const item = await boxOf(drawer.locator('[data-itemid]').first());
    expect(Math.abs(item.x - 16), 'the drawer: its first item at 16').toBeLessThanOrEqual(0.5);
  });

  test('Wochenwahl (K6): in Ruhe nur „⋯“; das Menü „Ablage zeigt“ mit drei Wochen und Zahlen; Vorwoche ändert die Ablage, nicht den Titel; der Chip und das Blättern stellen her', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const tray = page.locator(`${SCENE} [data-calside="open"]`);
    const sideHead = page.locator(`${SCENE} [data-calsidehead]`);
    await expect(sideHead.getByText(/Woche|KW/)).toHaveCount(0);
    // r14-sl1 (L-78): „Ablage · 4“ beside the stage switch of the narrow bar (the word „offen“ where it fits)
    const count = async () => Number(/Ablage · (\d+)/.exec(await sideHead.innerText())?.[1] ?? -1);
    const before = await count();
    await sideHead.getByRole('button', { name: 'Woche der Ablage: Gezeigte Woche', exact: true }).click();
    const menu = page.getByRole('menu', { name: 'Ablage zeigt' });
    await expect(menu).toBeVisible();
    const items = menu.getByRole('menuitemradio');
    await expect(items).toHaveCount(3);
    await expect(items.nth(0)).toHaveAccessibleName('Ablage: Vorwoche');
    await expect(items.nth(1)).toHaveAccessibleName('Ablage: gezeigte Woche');
    await expect(items.nth(2)).toHaveAccessibleName('Ablage: Folgewoche');
    await expect(items.nth(1)).toHaveAttribute('aria-checked', 'true');
    await expect(items.nth(0)).toContainText('KW 40');
    await expect(items.nth(1)).toContainText('KW 41');
    // R13-GK5-G4 (SPEZ-N195 §7.4): word and KW, the count right-aligned in one column, the check in a column of its own; the menu
    // right-aligned under „⋯“ and inside the bar (before 280 px wide, 40 px over the bar's edge, the counts frayed by 25 px)
    const rows = await items.evaluateAll((els) =>
      els.map((el) => {
        const texts = Array.from(el.querySelectorAll('div[dir="auto"], span')).filter((t) => t.childElementCount === 0 && (t.textContent ?? '').trim() !== '');
        const last = texts[texts.length - 1] as HTMLElement;
        return { count: (last.textContent ?? '').trim(), countRight: Math.round(last.getBoundingClientRect().right * 10) / 10, icons: el.querySelectorAll('svg').length };
      }),
    );
    expect(rows.map((r) => r.count), 'the counts').toEqual([expect.stringMatching(/^\d+$/), String(before), expect.stringMatching(/^\d+$/)]);
    expect(new Set(rows.map((r) => r.countRight)).size, `the counts end in one column: ${rows.map((r) => r.countRight).join(' · ')}`).toBe(1);
    expect(rows.map((r) => r.icons), 'no symbol; the check only in the chosen row').toEqual([0, 1, 0]);
    const menuBox = await boxOf(menu);
    const more = await boxOf(sideHead.getByRole('button', { name: /^Woche der Ablage: / }));
    const bar = await boxOf(page.locator(`${SCENE} [data-calside="open"]`));
    expect(Math.abs(menuBox.x + menuBox.width - (more.x + more.width)), 'right-aligned under „⋯“').toBeLessThanOrEqual(0.5);
    expect(menuBox.x + menuBox.width, 'inside the bar (its line)').toBeLessThanOrEqual(bar.x + bar.width - 1);
    expect(menuBox.x, 'inside the window').toBeGreaterThanOrEqual(8);
    await expectLesbar(items.nth(1).getByText('Gezeigte Woche', { exact: true }));
    await items.nth(0).click();
    await expect(menu).toHaveCount(0);
    await expect(title(page)).toHaveAccessibleName(/KW 41/);
    const chip = tray.getByRole('button', { name: /^Vorwoche · KW 40/ });
    await expect(chip).toBeVisible();
    await expect.poll(count).not.toBe(before);
    await chip.click();
    await expect(chip).toHaveCount(0);
    await expect.poll(count).toBe(before);
    // Folgewoche, then paging the calendar brings the shown week back
    await sideHead.getByRole('button', { name: /^Woche der Ablage: / }).click();
    await page.getByRole('menu', { name: 'Ablage zeigt' }).getByRole('menuitemradio', { name: 'Ablage: Folgewoche' }).click();
    await expect(tray.getByRole('button', { name: /^Folgewoche · KW 42/ })).toBeVisible();
    await navButton(page, 'Woche vor').click();
    await expect(title(page)).toHaveAccessibleName(/KW 42/);
    await expect(tray.getByRole('button', { name: /^Folgewoche/ })).toHaveCount(0);
    await expect(sideHead.getByRole('button', { name: 'Woche der Ablage: Gezeigte Woche', exact: true })).toBeVisible();
  });

  // r14-ka1 (E12; L-78): the ranges stand in a strip of 36 px (mouse), the hours keep their axis of 56 px – überholt durch E12: ONE
  // axis of at least 96 px for both views (K3), the day columns standing still between them and „Ganztägig“ in both. The last
  // column still ends at the same place in both views (the bar's lane, R13-GK5-B1)
  test('Streifen 36 px in Zeitbereiche, Achse 56 px in Stunden (E12); „Tag“ in beiden, die letzte Spalte endet gleich (1440 und 1229)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    for (const [w, h] of [[1440, 900], [1229, 584]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(450);
      const measure = async () => {
        const cols = await page.locator(CUR).first().evaluate((el) => Array.from(el.children).map((c) => c.getBoundingClientRect()).map((r) => ({ left: r.left, right: r.right })));
        const axis = (await page.locator(`${SCENE} [data-calaxis="1"]`).boundingBox())?.width ?? 0;
        const label = (await page.locator(SCENE).getByText(/^Tag$/i).first().textContent()) ?? '';
        return { first: cols[0].left, end: cols[cols.length - 1].right, axis, label: label.toLowerCase() };
      };
      await kalenderModus(page, 'Zeitbereiche');
      await page.waitForTimeout(400);
      const ranges = await measure();
      await kalenderModus(page, 'Stunden');
      await page.waitForTimeout(400);
      const hours = await measure();
      expect(Math.abs(ranges.axis - 36), `${w}: the strip`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(hours.axis - 56), `${w}: the hours' axis`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(hours.first - ranges.first - 20), `${w}: the first day starts 20 px later in the hours`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(hours.end - ranges.end), `${w}: the last day ends at the same place`).toBeLessThanOrEqual(0.5);
      expect([ranges.label, hours.label], `${w}: „Tag“ in both (the all-day row's eyebrow)`).toEqual(['tag', 'tag']);
    }
  });

  // R13-GK5-B1/G1 (Robin N195 „macht das auf jeden Fall einheitlich“; Anf. 6): the case above with Robin's scroll bars. Playwright
  // hides them (--hide-scrollbars) – with them „Stunden“ scrolls and „Zeitbereiche“ at 1440 × 900 not, and the columns of
  // „Stunden“ lost the bar's width (Sunday 9 px off). A launch option cannot change inside a describe: the test starts its own
  // Chrome with the bars (as r12-fs-kalender, r13-g14).
  // r14-ka1 (E12; L-78): the strip (36) and the hours' axis (56) differ, so the columns' left edges and widths do too – what the case
  // keeps is the bar's lane: the date bar's last column ends at the same place in both views and every body column stands under
  // its head. Überholt durch E12: „jede Tagesspalte und die letzte Breite Δ 0“
  test('echte Bildlaufleisten (Windows-Chrome): die letzte Tagesspalte endet in Zeitbereiche und Stunden gleich, die Leiste hat in beiden ihre Bahn (1440 Leiste offen und zu, 1229, 1024)', async ({ baseURL }) => {
    const own = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : { channel: 'chrome' }) });
    const errors: string[] = [];
    try {
      const context = await own.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna', baseURL });
      await dailyBackupOff(context);
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await freezeDevServer(page);
      await fixClock(page);
      await gotoReady(page, '/calendar');
      // the date bar's day heads and the body's columns: left edges and the last one's width (Sunday)
      const measure = () =>
        page.evaluate((cur) => {
          const pages = document.querySelectorAll(cur);
          const cols = (el: Element) => Array.from(el.children).map((c) => c.getBoundingClientRect());
          const head = cols(pages[0]);
          const body = cols(pages[pages.length - 1]);
          let n = pages[pages.length - 1] as HTMLElement | null;
          while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
          const r = (v: number) => Math.round(v * 10) / 10;
          return {
            bar: n ? n.offsetWidth - n.clientWidth : 0,
            scrolls: n ? n.scrollHeight > n.clientHeight + 1 : false,
            head: head.map((c) => r(c.left)),
            lastW: r(head[head.length - 1].width),
            body: body.map((c) => r(c.left)),
          };
        }, CUR);
      // does this Chrome give bars room of their own? A box that always scrolls (the body itself may not scroll here)
      const barRoom = await page.evaluate(() => {
        const box = document.createElement('div');
        box.style.cssText = 'position:absolute;top:-200px;width:100px;height:100px;overflow:scroll';
        document.body.appendChild(box);
        const w = box.offsetWidth - box.clientWidth;
        box.remove();
        return w;
      });
      // a Chrome with overlay bars has nothing to show: reported as skipped, not as passed
      test.skip(barRoom === 0, 'overlay scroll bars: the columns cannot differ');
      const cases: { name: string; prepare: () => Promise<void> }[] = [
        { name: '1440 offen', prepare: async () => {} },
        { name: '1440 zu', prepare: async () => trayButton(page).click() },
        { name: '1229 × 584', prepare: async () => page.setViewportSize({ width: 1229, height: 584 }) },
        { name: '1024 × 768', prepare: async () => page.setViewportSize({ width: 1024, height: 768 }) },
      ];
      let scrolled = 0;
      for (const c of cases) {
        await c.prepare();
        await page.waitForTimeout(450);
        await kalenderModus(page, 'Zeitbereiche');
        await page.waitForTimeout(400);
        const ranges = await measure();
        await kalenderModus(page, 'Stunden');
        await page.waitForTimeout(400);
        const hours = await measure();
        if (ranges.scrolls !== hours.scrolls) scrolled++;
        const end = (v: typeof ranges) => v.head[v.head.length - 1] + v.lastW;
        expect(Math.abs(end(hours) - end(ranges)), `${c.name}: Sunday ends at the same place`).toBeLessThanOrEqual(0.15);
        expect(hours.bar, `${c.name}: the bar's lane in both views`).toBe(ranges.bar);
        // the body's columns under the date bar's (the joint over the bar, r12fs/fs3)
        for (const v of [ranges, hours]) for (let i = 0; i < v.head.length; i++) expect(Math.abs(v.body[i] - v.head[i]), `${c.name}: column ${i} under its head`).toBeLessThanOrEqual(0.5);
      }
      // the case that broke: one view scrolls, the other not (1440 × 900 with the default seed)
      expect(scrolled, 'at least one window where only one view scrolls').toBeGreaterThan(0);
    } finally {
      await own.close();
    }
    expect(errors, 'page errors').toEqual([]);
  });
});
