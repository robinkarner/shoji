// Kopfzeile: Stufen, Lage der Ansichten, Handy-Umschalter (r13-gk3, Anlauf; N187,
// 
// N197 K1; docs/runde13/n187/SPEZ.md §2, §9 A1–A6): the bar is 57 px (touch 61) with its hairline, nothing reaches below
// it, every control on one centre line; the views stand where the stage says (core/layout/topbarFit: centred ± 1 or 24 px after
// the brand; stage 6 centred for the view shown, R13-GK3-B1) at 1920, 1440, 1280, 1024, 768 (mouse), 1180 and 820 (touch); an open
// side panel changes no rectangle of the bar and no pixel of it (A5; R13-GK3-B5, B6: board left, calendar and pinboard right ×
// 1440, 1024, 1180 and 820 touch), the five views draw the same bar (A6); the phone (390, 360) has its switcher, ↶, the menu and
// the account without overflow, and the switcher opens the five views.
// r14-ru (E29; N237 to VARIANTEN-2 question 1, N280): at the touch ↷ stands below 1024 px only from the
// smallest width where the stage keeps with it (topbarFit touchRedoFrom, 1005 px since r14-ze, before 996), 768 and 820 stay as
// before; ↷ 44 px redoes; holding ↶ opens the history with „Wiederholen“ with and without ↷, with the mouse and at the touch.
// r14-ze (ME19, N315): the phone's switcher shows the full name everywhere – „Markdown“ whole at 390, 360 and 320 px (the short
// name „Editor“ is gone); with „Markdown“ 1180 px at the touch is stage 1 (before 2).
// r14-ph (ME20, L-78 with N314): six views with „Fotos“ and ten stages – 1180 px at
// the touch is stage 3 (all names, tight, centred), 1024 px stage 7 (all names, the mark alone), 820 px stage 8 (before 6);
// ↷ at the touch from 1004 px; the phone's menu has six rows; dragging the window from 768 to 1920 px and back never flutters.
// r14-gl3 (G-E17 „Namen“; L-78 with N377 and N365): eleven stages – 820 px at the touch is the new stage 8 (all six names
// without symbols, the mark alone, 24 px after it; before: only the chosen name centred, now stage 9 – 810 px); every tab draws its
// symbol where the stage says (all but stage 8).

import type { Locator, Page } from '@playwright/test';

import { VIEW_KEYS, type ViewKey } from '../../src/core/domain/types';
import { VIEW_NAMES } from '../../src/core/domain/viewNames';
import { BAR_INNER_H, BAR_PAD, BAR_PAD_PHONE, NAV_TRACK_PAD, navPlacement, phoneSwitcherSlack, TAB_H, TOPBAR_STAGES, topbarRedo, topbarStage, topbarTools, touchRedoFrom } from '../../src/core/layout/topbarFit';
import { ansicht, ansichtMenue } from './ansicht';
import { type Pixels, pixelDiff, pixelsOf } from './bildpunkte';
import { boxOf, expect, gotoReady, onScreen, openCanvasAt, SEED_COLUMNS, SEED_ITEM, test, timedMouse } from './fixtures';
import { expectBarUniform } from './gestaltung';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface BarShot {
  bar: Box;
  track: Box | null;
  /** `symbol`: the tab draws its symbol (r14-gl3: not in stage 8). */
  tabs: { name: string; selected: boolean; named: boolean; symbol: boolean; box: Box }[];
  /** Every visible control of the bar with its name and box (the stable picture for A5/A6). */
  controls: { name: string; box: Box }[];
  /** Elements reaching below the hairline (A3). */
  below: string[];
  overflow: boolean;
}

const topbar = (page: Page): Locator => page.locator('[data-tabscene="active"]').getByRole('toolbar', { name: 'Kopfzeile' });

/** The bar as boxes: track, tabs (named = its text shows), every control and what reaches below the hairline. */
async function shoot(page: Page): Promise<BarShot> {
  return topbar(page).evaluate((root: Element) => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.left * 100) / 100, y: Math.round(r.top * 100) / 100, w: Math.round(r.width * 100) / 100, h: Math.round(r.height * 100) / 100 };
    };
    const bar = root.getBoundingClientRect();
    const track = root.querySelector('[role="tablist"]');
    const tabs = [...root.querySelectorAll('[role="tab"]')].map((t) => {
      const text = [...t.querySelectorAll('*')].find((e) => [...e.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim().length > 0));
      const svg = t.querySelector('svg');
      return {
        name: t.getAttribute('aria-label') ?? '',
        selected: t.getAttribute('aria-selected') === 'true',
        named: !!text && text.getBoundingClientRect().width > 0,
        symbol: !!svg && svg.getBoundingClientRect().width > 0,
        box: box(t),
      };
    });
    const controls = [...root.querySelectorAll('[role="button"], [role="tab"]')]
      .filter((e) => e.getBoundingClientRect().width > 0)
      .map((e) => ({ name: (e.getAttribute('aria-label') ?? '').replace(/:.*$/, ''), box: box(e) }));
    const below = [...root.querySelectorAll('*')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.height > 0 && r.width > 0 && r.bottom > bar.bottom - 1 + 0.5;
      })
      .map((e) => `${e.tagName} ${(e.getAttribute('aria-label') ?? '').slice(0, 30)} ${e.getBoundingClientRect().bottom}`);
    return { bar: box(root), track: track ? box(track) : null, tabs, controls, below, overflow: (root as HTMLElement).scrollWidth > (root as HTMLElement).clientWidth };
  });
}

/** The wide bar at `width` matches its stage: height, place and size of the track, which tabs say their name, tools on the right. */
async function expectWideBar(page: Page, width: number, touch: boolean, view: ViewKey, what: string): Promise<BarShot> {
  const stage = topbarStage({ width, touch });
  const look = TOPBAR_STAGES[stage];
  const place = navPlacement(stage, width, touch, view);
  const shot = await shoot(page);
  const inner = BAR_INNER_H[touch ? 'touch' : 'mouse'];
  const trackH = TAB_H[touch ? 'touch' : 'mouse'] + 2 * NAV_TRACK_PAD;
  expect(shot.bar.h, `${what}: A1 Höhe samt Haarlinie`).toBe(inner + 1);
  expect(shot.below, `${what}: A3 nichts unter der Haarlinie`).toEqual([]);
  expect(shot.overflow, `${what}: kein Überlauf`).toBe(false);
  expect(shot.track, `${what}: die Ansichten`).not.toBeNull();
  const track = shot.track!;
  expect(Math.abs(track.x - place.left), `${what}: Stufe ${stage} links ${track.x} statt ${place.left}`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(track.w - place.width), `${what}: Stufe ${stage} Breite ${track.w} statt ${place.width}`).toBeLessThanOrEqual(0.5);
  expect(Math.abs(track.y - (inner - trackH) / 2), `${what}: Spur oben`).toBeLessThanOrEqual(0.5);
  expect(track.h, `${what}: Spur hoch`).toBe(trackH);
  if (place.anchor === 'center') expect(Math.abs(track.x + track.w / 2 - width / 2), `${what}: A4 mittig`).toBeLessThanOrEqual(1);
  // which tabs say their name (stage 1–8 all, 9/10 the chosen one, 11 none; r14-gl3, before r14-ph's 1–7, 8/9, 10)
  const named = shot.tabs.filter((t) => t.named).map((t) => t.name);
  const expected = look.labels === 'all' ? VIEW_KEYS.map((k) => VIEW_NAMES[k]) : look.labels === 'chosen' ? [VIEW_NAMES[view]] : [];
  expect(named, `${what}: Namen in Stufe ${stage}`).toEqual(expected);
  // r14-gl3 (G-E17): the symbols where the stage draws them – stage 8 says the names alone, a bare tab always has its symbol
  for (const t of shot.tabs) expect(t.symbol, `${what}: Symbol ${t.name} in Stufe ${stage}`).toBe(look.icons || !t.named);
  expect(shot.tabs.map((t) => t.name), `${what}: Reihenfolge`).toEqual(VIEW_KEYS.map((k) => VIEW_NAMES[k]));
  expect(shot.tabs.find((t) => t.selected)?.name, `${what}: gewählt`).toBe(VIEW_NAMES[view]);
  // the tools end 16 px before the edge; ↶ starts where their width says (r14-ru: with ↷ where topbarRedo has it)
  const tools = topbarTools(touch, false, width, false, topbarRedo({ width, touch, stage }));
  const undo = shot.controls.find((c) => c.name === 'Rückgängig');
  expect(undo, `${what}: Rückgängig`).toBeDefined();
  expect(Math.abs(undo!.box.x - (width - BAR_PAD - tools.width)), `${what}: Werkzeuge rechts (↶ bei ${undo!.box.x})`).toBeLessThanOrEqual(0.5);
  await expectBarUniform(topbar(page), { what });
  return shot;
}

/** Boxes of the bar without the tabs' colours: the same picture in every state (A5) and view (A6). */
const geometry = (s: BarShot) => ({ bar: s.bar, track: s.track, controls: s.controls.map((c) => [c.name.replace(/^Ansicht wechseln.*/, 'Ansicht wechseln'), c.box]) });

/** The bar's pixels with its hairline (the pointer far below it, transitions finished). */
async function barPixels(page: Page): Promise<Pixels> {
  const vp = page.viewportSize()!;
  await page.mouse.move(vp.width / 2, vp.height - 4);
  const bar = (await shoot(page)).bar;
  return pixelsOf(page, await page.screenshot({ clip: { x: 0, y: 0, width: vp.width, height: bar.h }, animations: 'disabled' }));
}

/** The view's details open from its address (board and calendar: ?item=, the pinboard: a chosen card and the key I). */
async function openDetailsOf(page: Page, view: 'board' | 'calendar' | 'canvas'): Promise<void> {
  if (view === 'canvas') {
    // clear of the islands (the name stands over the surface's top left corner)
    const card = await onScreen(page.locator('[data-tabscene="active"] [data-canvascard]'), { inset: { top: 140, bottom: 90 } });
    const b = await boxOf(card);
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.touchscreen.tap(b.x + 20, b.y + 12);
    else await page.mouse.click(b.x + 20, b.y + 12);
    await expect(card).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
  } else await gotoReady(page, `${view === 'board' ? '/' : '/calendar'}?item=${SEED_ITEM}`);
  const panel = page.locator('[data-tabscene="active"] [data-overlay="details"], [data-tabscene="active"] [data-panel="details"]').filter({ visible: true }).first();
  await expect(panel).toBeVisible();
  // the panel stands (its glide is over): two equal readings of its left edge
  let last = NaN;
  await expect
    .poll(async () => {
      const x = Math.round((await boxOf(panel)).x);
      const still = x === last;
      last = x;
      return still;
    })
    .toBe(true);
}

/**
 * R13-GK3-B6 (A5 in every combination): board with the details on the left, calendar and pinboard on the right – an open panel
 * changes no rectangle of the bar; R13-GK3-B5 / G3: and no pixel of it (the overlay's shadow darkened the hairline and the bar's
 * lowest rows, SPEZ §2.5 „ändert … keinen Ton“).
 */
async function expectBarUntouchedByDetails(
  page: Page,
  width: number,
  views: readonly ('board' | 'calendar' | 'canvas')[] = ['board', 'calendar', 'canvas'],
  /** R14-GL3-B2: leave the chosen tab's own pixels out of the comparison (H-211) – everything else of the bar must stay equal. */
  opts: { besideChosenTab?: boolean } = {},
): Promise<void> {
  for (const view of views) {
    const what = `${width} px ${view}`;
    if (view === 'canvas') await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 2);
    else await gotoReady(page, view === 'board' ? '/' : '/calendar');
    const closed = geometry(await shoot(page));
    const plain = await barPixels(page);
    await openDetailsOf(page, view);
    expect(geometry(await shoot(page)), `${what}: A5 Rechtecke mit offener Leiste`).toEqual(closed);
    const open = await barPixels(page);
    if (opts.besideChosenTab) {
      const tab = await boxOf(topbar(page).getByRole('tab', { selected: true }));
      const s = plain.width / width;
      for (const px of [plain, open])
        for (let y = Math.floor(tab.y * s); y < Math.ceil((tab.y + tab.height) * s) && y < px.height; y++)
          for (let x = Math.floor(tab.x * s); x < Math.ceil((tab.x + tab.width) * s) && x < px.width; x++) px.data.fill(0, (y * px.width + x) * 4, (y * px.width + x) * 4 + 4);
    }
    const diff = pixelDiff(plain, open);
    test.info().annotations.push({ type: `A5 ${what}`, description: `${diff.count} Bildpunkte anders, höchstens Δ ${diff.max}` });
    expect(diff, `${what}: A5 kein Bildpunkt der Leiste ändert sich`).toEqual({ count: 0, max: 0 });
  }
}

const undoButton = (page: Page): Locator => topbar(page).getByRole('button', { name: /^Rückgängig/ });
const redoButton = (page: Page): Locator => topbar(page).getByRole('button', { name: /^Wiederholen/ });
const redoRow = (page: Page): Locator => page.getByRole('menuitem', { name: /^Wiederholen: Spalte ausgeblendet/ });
const columnHead = (page: Page, name: string): Locator => page.locator(`[data-tabscene="active"] [data-colhead]`).filter({ hasText: name });

/** A press as the pointer does it: a tap at the touch, else a click. */
async function pressOn(page: Page, target: Locator): Promise<void> {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await target.tap();
  else await target.click();
}

/**
 * r14-ru: a history with something to undo and something to redo – two columns hidden in the menu „Ansicht“, the second brought
 * back with ↶. Returns the head of the second column (visible; „Wiederholen“ hides it again) and of the first (hidden).
 */
async function historyBothWays(page: Page): Promise<{ again: Locator; still: Locator }> {
  const [still, again] = [columnHead(page, SEED_COLUMNS[1]), columnHead(page, SEED_COLUMNS[2])];
  for (const [name, head] of [
    [SEED_COLUMNS[1], still],
    [SEED_COLUMNS[2], again],
  ] as const) {
    await expect(head.first()).toBeVisible();
    await ansichtMenue(page, name);
    await expect(head).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
  await pressOn(page, undoButton(page));
  await expect(again.first()).toBeVisible();
  await expect(still).toHaveCount(0);
  return { again, still };
}

/**
 * Holds ↶ longer than MENU_HOLD_MS (450): the finger through CDP touch events (a slow page only lengthens the hold), the mouse with
 * timedMouse (L-42).
 */
async function holdUndo(page: Page, touch: boolean): Promise<void> {
  const b = await boxOf(undoButton(page));
  const at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, id: 1 }] });
      await page.waitForTimeout(750);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    return;
  }
  const mouse = await timedMouse(page);
  try {
    await mouse.down(at.x, at.y, 0);
    await mouse.up(at.x, at.y, 750);
  } finally {
    await mouse.detach();
  }
}

/** Holding ↶ opens the history: its row „Wiederholen: …“ redoes; the hold itself undid nothing. */
async function expectHoldOffersRedo(page: Page, touch: boolean, what: string): Promise<void> {
  const { again, still } = await historyBothWays(page);
  await holdUndo(page, touch);
  await expect(redoRow(page), `${what}: „Wiederholen“ im Verlauf`).toBeVisible();
  await expect(still, `${what}: the hold undid nothing`).toHaveCount(0);
  await expect(again.first()).toBeVisible();
  await pressOn(page, redoRow(page));
  await expect(again, `${what}: „Wiederholen“ hides the column again`).toHaveCount(0);
  // both columns back (the hidden columns are stored – a reload would keep them hidden)
  await pressOn(page, undoButton(page));
  await expect(again.first()).toBeVisible();
  await pressOn(page, undoButton(page));
  await expect(still.first()).toBeVisible();
}

test.describe('Kopfzeile: Stufen und Lage mit der Maus (SPEZ §2.4, A1–A4)', { tag: ['@desktop', '@kopfzeile'] }, () => {
  // r14-ru (E29 „Halten auf ↶ öffnet überall den Verlauf mit „Wiederholen““): with ↷ beside it too
  test('r14-ru: Halten auf ↶ öffnet mit der Maus den Verlauf mit „Wiederholen“ (↷ daneben), das Halten macht nichts rückgängig', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(redoButton(page)).toBeVisible();
    await expectHoldOffersRedo(page, false, '1440 px Maus');
  });

  test('1920, 1440, 1280, 1024 and 768 px: stage, place of the views and tools on board and calendar', async ({ page }) => {
    for (const [url, view] of [
      ['/', 'board'],
      ['/calendar', 'calendar'],
    ] as const) {
      await gotoReady(page, url);
      for (const width of [1920, 1440, 1280, 1024, 768]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(async () => (await shoot(page)).bar.w).toBe(width);
        await expectWideBar(page, width, false, view, `${url} ${width} px`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });

  for (const width of [1440, 1024]) {
    test(`A5 at ${width} px: board (details left), calendar and pinboard (right) – no rectangle and no pixel of the bar changes`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await expectBarUntouchedByDetails(page, width);
    });
  }

  test('A6: the six views draw the same bar – only the chosen tab changes (1440 px)', async ({ page }) => {
    await gotoReady(page, '/');
    const board = await shoot(page);
    for (const k of VIEW_KEYS) {
      await topbar(page).getByRole('tab', { name: VIEW_NAMES[k], exact: true }).click();
      await expect(topbar(page).getByRole('tab', { name: VIEW_NAMES[k], exact: true })).toHaveAttribute('aria-selected', 'true');
      const shot = await shoot(page);
      expect(geometry(shot), `${VIEW_NAMES[k]}: dieselbe Leiste wie das Wochenboard`).toEqual(geometry(board));
      expect(shot.below, `${VIEW_NAMES[k]}: nichts unter der Haarlinie`).toEqual([]);
    }
  });

  // r14-ph (ME20, requirement 3: „Fensterziehen von 768 bis 1920 ohne Flattern“): the window's edge dragged in steps of 12 px (less
  // than the hysteresis of 16) from 768 to 1920 and back. At every step the views stand where the stage of the rule says – reckoned
  // the way the bar does it, with the stage and width before as `prev` – and the stage only gets richer while growing and only
  // poorer while shrinking: no tab jumps back and forth.
  test('N314: Fenster von 768 bis 1920 px und zurück ziehen – die Stufe wechselt nur in eine Richtung, nichts flattert', async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 768, height: 900 });
    await gotoReady(page, '/');
    const up = Array.from({ length: Math.floor((1920 - 768) / 12) + 1 }, (_, i) => 768 + 12 * i);
    const widths = [...up, ...up.slice(0, -1).reverse()];
    let prev: ReturnType<typeof topbarStage> | undefined;
    let prevWidth: number | undefined;
    const seen: [number, number][] = [];
    for (const [i, width] of widths.entries()) {
      await page.setViewportSize({ width, height: 900 });
      const stage = topbarStage({ width, touch: false, prev, prevWidth });
      const place = navPlacement(stage, width, false, 'board');
      await expect
        .poll(async () => {
          const s = await shoot(page);
          return s.bar.w === width && s.track !== null && Math.abs(s.track.x - place.left) <= 0.5 && Math.abs(s.track.w - place.width) <= 0.5;
        }, { message: `${width} px: Stufe ${stage} (links ${place.left}, breit ${place.width})` })
        .toBe(true);
      const growing = i < up.length;
      if (prev !== undefined) expect(growing ? stage <= prev : stage >= prev, `${width} px ${growing ? 'größer' : 'kleiner'}: ${prev} → ${stage}`).toBe(true);
      if (stage !== prev) seen.push([width, stage]);
      prev = stage;
      prevWidth = width;
    }
    test.info().annotations.push({ type: 'Stufenwechsel', description: JSON.stringify(seen) });
    // up: 10 → 1 passes every stage once at most; down again the same (r14-gl3: eleven stages, 768 px is stage 10)
    expect(seen.length).toBeLessThanOrEqual(2 * 9 + 1);
  });
});

test.describe('Kopfzeile am iPad (SPEZ §2.4, §2.7)', { tag: ['@ipad', '@kopfzeile'] }, () => {
  // r14-ph (N314): with six views 820 is stage 8, 1180 stage 3 (all names, tight, centred). r14-gl3 (N377): stage 8 is all names
  // without symbols, the mark alone (before: only the chosen name, full brand)
  test('820 px upright (stage 8) and 1180 px across (stage 3): stage, place, 44-px targets, no ↷ below 1024 px', async ({ page }) => {
    for (const [width, height] of [
      [820, 1180],
      [1180, 820],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const [url, view] of [
        ['/', 'board'],
        ['/calendar', 'calendar'],
      ] as const) {
        await gotoReady(page, url);
        const shot = await expectWideBar(page, width, true, view, `${url} ${width} px Touch`);
        for (const c of shot.controls) expect(Math.min(c.box.w, c.box.h), `${width} px: ${c.name} ≥ 44`).toBeGreaterThanOrEqual(44);
        expect(shot.controls.some((c) => c.name === 'Wiederholen'), `${width} px: ↷`).toBe(width >= 1024);
        expect(shot.controls.some((c) => /Darstellung$/.test(c.name)), `${width} px: kein Hell/Dunkel am Touch`).toBe(false);
      }
    }
  });

  // r14-ru (E29; N237, N280): ↷ below 1024 px only from the smallest width where the stage keeps with it
  test('r14-ru: ↷ am Touch erst ab der kleinsten Breite, an der die Stufe mit ihm passt; 768 und 820 ohne; ↷ 44 px wiederholt; Halten auf ↶ zeigt „Wiederholen“', async ({ page }) => {
    const from = touchRedoFrom();
    expect(from, 'below 1024 px (topbarFit: 1004 since r14-ph, 1005 since r14-ze)').toBeLessThan(1024);
    for (const [width, height] of [
      [768, 1024],
      [820, 1180],
      [from - 1, 820],
      [from, 820],
    ] as const) {
      await page.setViewportSize({ width, height });
      await gotoReady(page, '/');
      // the stage as before, the tools with ↷ only from `from`
      const shot = await expectWideBar(page, width, true, 'board', `${width} px Touch`);
      expect(shot.controls.some((c) => c.name === 'Wiederholen'), `${width} px: ↷`).toBe(width >= from);
      for (const c of shot.controls) expect(Math.min(c.box.w, c.box.h), `${width} px: ${c.name} ≥ 44`).toBeGreaterThanOrEqual(44);
    }
    // 820 px (the iPad upright, no ↷): holding ↶ offers „Wiederholen“
    await page.setViewportSize({ width: 820, height: 1180 });
    await gotoReady(page, '/');
    await expect(redoButton(page)).toHaveCount(0);
    await expectHoldOffersRedo(page, true, '820 px Touch');
    // the smallest width with ↷: the gaps of the touch from 1024 px (↶ 2 ↷ 12 Menü), ↷ 44 px, it redoes the last undone action;
    // holding ↶ beside it offers „Wiederholen“ as well
    await page.setViewportSize({ width: from, height: 820 });
    await gotoReady(page, '/');
    await expect(redoButton(page)).toBeVisible();
    await expectTouchZiel(redoButton(page), 44, { name: '↷' });
    const [u, r, m] = [await boxOf(undoButton(page)), await boxOf(redoButton(page)), await boxOf(topbar(page).locator('[data-viewmenu]'))];
    expect(Math.round(r.x - (u.x + u.width)), '↶ 2 ↷').toBe(2);
    expect(Math.round(m.x - (r.x + r.width)), '↷ 12 Menü').toBe(12);
    const { again } = await historyBothWays(page);
    await expect(redoButton(page)).toHaveAccessibleName(/^Wiederholen: Spalte ausgeblendet/);
    await redoButton(page).tap();
    await expect(again, '↷ hides the column again').toHaveCount(0);
    await undoButton(page).tap();
    await expect(again.first()).toBeVisible();
    await holdUndo(page, true);
    await expect(redoRow(page)).toBeVisible();
    await redoRow(page).tap();
    await expect(again).toHaveCount(0);
  });

  for (const [width, height] of [
    [1180, 820],
    [820, 1180],
  ] as const) {
    test(`A5 at ${width} px touch: board (details left), calendar and pinboard (right) – no rectangle and no pixel of the bar changes`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      // r14-gl3: the pinboard at 820 stands in its own case below (Handtest H-211)
      await expectBarUntouchedByDetails(page, width, width === 820 ? ['board', 'calendar'] : undefined);
    });
  }

  // r14-gl3 (G-E17, H-211): at 820 (stage 8, all names) the chosen „Pinnwand“ (x 364–451, its corners now 6) stands where the
  // pinboard's overlay opens; with the overlay Chrome draws two corner pixels of the card (447,8 and 447,51) 1 step of one channel
  // apart (in both directions from run to run; at rest the bar stays the same over 1.5 s). The rectangles stay; no shadow reaches
  // the bar (the hairline and the bar's lowest rows are equal). A raster difference of the card's own corner, not a tone the
  // overlay lays over the bar (R13-GK3-B5) – marked, not loosened (tests/README.md, „Rote Tests“), until Robin's look (H-211).
  test('A5 at 820 px touch: the pinboard (details right) – no rectangle and no pixel of the bar changes', async ({ page }) => {
    test.fixme(true, 'Handtest H-211: Δ 1 in einem Farbkanal an zwei Eckpunkten der gewählten Karte „Pinnwand“ bei offener Leiste (Rasterung, kein Schatten über der Leiste)');
    await page.setViewportSize({ width: 820, height: 1180 });
    await expectBarUntouchedByDetails(page, 820, ['canvas']);
  });

  // R14-GL3-B2 (Sammelrunde „schluss“): the case above is marked whole – the rectangles, the hairline and every pixel beside the
  // chosen tab are checked here, only the chosen tab's own two corner pixels wait for H-211
  test('A5 at 820 px touch: the pinboard (details right) – no rectangle changes, no pixel beside the chosen tab', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await expectBarUntouchedByDetails(page, 820, ['canvas'], { besideChosenTab: true });
  });

  // R13-GK3-B1, R13-GK3-G1 (decision of the lead after N197; mock-up k-820-ipad.png): the stage with
  // only the chosen name (6, since r14-ph 8, since r14-gl3 9 – 810 px) centred for the view shown. Überholt
  //. r14-gl3 (G-E17, L-78 with N377): 820 px is stage 8 – all names,
  // 24 px after the mark, the same place and width in every view
  test('820 px (stage 8): every view the same group 24 px after the mark; 810 px (stage 9): centred ± 1 in every view', async ({ page }) => {
    for (const [width, stage] of [
      [820, 8],
      [810, 9],
    ] as const) {
      await page.setViewportSize({ width, height: 1180 });
      await gotoReady(page, '/');
      expect(topbarStage({ width, touch: true }), `${width} px`).toBe(stage);
      for (const k of VIEW_KEYS) {
        await topbar(page).getByRole('tab', { name: VIEW_NAMES[k], exact: true }).click();
        await expect(topbar(page).getByRole('tab', { name: VIEW_NAMES[k], exact: true })).toHaveAttribute('aria-selected', 'true');
        const track = (await shoot(page)).track!;
        const place = navPlacement(stage, width, true, k);
        expect(Math.abs(track.x - place.left), `${width} ${VIEW_NAMES[k]}: links ${track.x} statt ${place.left}`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(track.w - place.width), `${width} ${VIEW_NAMES[k]}: breit ${track.w} statt ${place.width}`).toBeLessThanOrEqual(0.5);
        if (stage === 9) expect(Math.abs(track.x + track.w / 2 - width / 2), `${width} ${VIEW_NAMES[k]}: mittig`).toBeLessThanOrEqual(1);
        else expect(place.anchor, `${width}: nach der Marke`).toBe('left');
      }
    }
  });
});

test.describe('Kopfzeile am Handy (SPEZ §2.6, R5-E5)', { tag: ['@mobile', '@kopfzeile'] }, () => {
  test('390 and 360 px: switcher, ↶, menu and account in 57 px, nothing over the edge or below the hairline', async ({ page }) => {
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      for (const [url, view] of [
        ['/', 'board'],
        ['/calendar', 'calendar'],
      ] as const) {
        await gotoReady(page, url);
        const shot = await shoot(page);
        const what = `${url} ${width} px`;
        expect(shot.bar.h, `${what}: A1`).toBe(57);
        expect(shot.below, `${what}: A3`).toEqual([]);
        expect(shot.overflow, `${what}: kein Überlauf`).toBe(false);
        expect(shot.track, `${what}: keine Reiter am Handy`).toBeNull();
        const switcher = shot.controls.find((c) => c.name === 'Ansicht wechseln');
        expect(switcher, `${what}: Umschalter`).toBeDefined();
        // r14-ka2 (requirement 2, Attrappe A 390 × 844; L-78): in the calendar its tray handle stands first – the switcher 4 px after
        // the handle's face (with its own 8 px before the symbol: 12 px, R14-KA2-G3); elsewhere it stands at the bar's padding
        const lead = shot.controls.find((c) => c.name.startsWith('Ablage'));
        expect(!!lead, `${what}: the tray handle only in the calendar`).toBe(view === 'calendar');
        expect(lead?.box.x ?? BAR_PAD_PHONE, `${what}: links`).toBe(BAR_PAD_PHONE);
        expect(switcher!.box.x, `${what}: Umschalter links`).toBeCloseTo(lead ? lead.box.x + lead.box.w + 4 : BAR_PAD_PHONE, 0);
        await expect(topbar(page).getByRole('button', { name: /^Ansicht wechseln/ })).toContainText(VIEW_NAMES[view]);
        const right = Math.max(...shot.controls.map((c) => c.box.x + c.box.w));
        expect(right, `${what}: rechts 8 px Rand`).toBeLessThanOrEqual(width - BAR_PAD_PHONE + 0.5);
        const firstTool = Math.min(...shot.controls.filter((c) => c.name !== 'Ansicht wechseln' && c !== lead).map((c) => c.box.x));
        expect(firstTool - (switcher!.box.x + switcher!.box.w), `${what}: Umschalter und Werkzeuge getrennt`).toBeGreaterThanOrEqual(8);
        for (const c of shot.controls) expect(c.box.h, `${what}: ${c.name} 44 hoch`).toBe(44);
        await expectBarUniform(topbar(page), { what });
      }
    }
  });

  // r14-ze (requirement 8; N315, überholt R5-E5 „Editor“ below 375 px): „Markdown“ whole at every phone width – at 320 px the gap
  // of 8 lacks 2 px, the bar's space-between leaves 6 (phoneSwitcherSlack); the name is never cut and stays one 44-px target
  test('„Markdown“ in the switcher at 390, 360 and 320 px: the whole name, nothing cut, the tools apart', async ({ page }) => {
    await gotoReady(page, '/');
    await ansicht(page, 'Markdown');
    for (const width of [390, 360, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const switcher = topbar(page).getByRole('button', { name: /^Ansicht wechseln/ });
      await expect(switcher).toHaveAccessibleName('Ansicht wechseln: Markdown');
      const name = switcher.getByText('Markdown', { exact: true });
      await expect(name).toBeVisible();
      await expectLesbar(name, { name: `${width} „Markdown“` });
      await expectTouchZiel(switcher, 44, { name: `${width} Umschalter` });
      const shot = await shoot(page);
      expect(shot.overflow, `${width}: kein Überlauf`).toBe(false);
      const sw = shot.controls.find((c) => c.name === 'Ansicht wechseln')!;
      const firstTool = Math.min(...shot.controls.filter((c) => c.name !== 'Ansicht wechseln').map((c) => c.box.x));
      const gap = firstTool - (sw.box.x + sw.box.w);
      // reckoned with the name rounded up to a whole pixel (88), drawn at its measured 87.13: up to 1 px more room
      const slack = phoneSwitcherSlack('library', width);
      expect(gap, `${width}: Abstand zu den Werkzeugen wie gerechnet (${slack})`).toBeGreaterThanOrEqual(slack - 0.5);
      expect(gap, `${width}: Abstand zu den Werkzeugen wie gerechnet (${slack})`).toBeLessThanOrEqual(slack + 1);
      expect(gap, `${width}: Umschalter und Werkzeuge getrennt`).toBeGreaterThanOrEqual(width === 320 ? 6 : 8);
    }
  });

  // r14-ph (N314, requirement 5): six rows – „Fotos“ last; 390 × 844 and 360 × 780 unchanged
  test('the switcher opens the six views 6 px under the bar; a row changes the view', async ({ page }) => {
    for (const [width, height] of [
      [390, 844],
      [360, 780],
    ] as const) {
      await page.setViewportSize({ width, height });
      await gotoReady(page, '/');
      await topbar(page).getByRole('button', { name: /^Ansicht wechseln/ }).click();
      const menu = page.getByRole('menu', { name: 'Ansichten' });
      await expect(menu).toBeVisible();
      const rows = menu.getByRole('menuitemradio');
      await expect(rows).toHaveText(VIEW_KEYS.map((k) => VIEW_NAMES[k]));
      await expect(rows).toHaveCount(6);
      await expect(menu.getByRole('menuitemradio', { name: 'Wochenboard' })).toHaveAttribute('aria-checked', 'true');
      const box = (await menu.boundingBox())!;
      expect(box.x, `${width}: links bündig mit dem Umschalter`).toBe(BAR_PAD_PHONE);
      expect(box.y, `${width}: 6 px unter der Leiste`).toBe(57 + 6);
      expect(box.width).toBe(248);
      for (const r of await rows.all()) {
        await expectTouchZiel(r, 44, { name: `${width} ${await r.textContent()}` });
        expect((await r.boundingBox())!.height).toBe(44);
      }
      // the last row („Fotos“) whole on the screen
      const last = (await rows.last().boundingBox())!;
      expect(last.y + last.height, `${width}: „Fotos“ ganz sichtbar`).toBeLessThanOrEqual(height);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await topbar(page).getByRole('button', { name: /^Ansicht wechseln/ }).click();
    const menu = page.getByRole('menu', { name: 'Ansichten' });
    await menu.getByRole('menuitemradio', { name: 'Kalender' }).click();
    await expect(page).toHaveURL(/\/calendar$/);
    await expect(page.locator('[data-tabscene="active"]').getByRole('button', { name: /^Ansicht wechseln/ })).toContainText('Kalender');
  });

  // r14-ph (requirement 5): the iPhone across, 844 × 390 – the phone's bar; the menu's last row whole above the home indicator
  // (21 px, R14-FO-G2) or the menu visibly scrollable, its rows 44 px
  test('844 × 390 quer: das Menü der sechs Ansichten – „Fotos“ ganz über dem Home-Balken sichtbar oder das Menü sichtbar rollbar', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await gotoReady(page, '/');
    await topbar(page).getByRole('button', { name: /^Ansicht wechseln/ }).click();
    const menu = page.getByRole('menu', { name: 'Ansichten' });
    await expect(menu).toBeVisible();
    const rows = menu.getByRole('menuitemradio');
    await expect(rows).toHaveCount(6);
    const last = (await rows.last().boundingBox())!;
    const scroll = await menu.evaluate((m) => {
      const boxes = [m, ...m.querySelectorAll('*')].filter((e) => e.scrollHeight - e.clientHeight >= 1 && getComputedStyle(e).overflowY !== 'visible');
      return boxes.length > 0;
    });
    test.info().annotations.push({ type: '844 × 390', description: `letzte Zeile unten bei ${last.y + last.height}, rollbar: ${scroll}` });
    expect(last.y + last.height <= 390 - 21 || scroll, '„Fotos“ ganz sichtbar oder das Menü rollbar').toBe(true);
    for (const r of await rows.all()) expect((await r.boundingBox())!.height).toBe(44);
    await rows.last().click();
    await expect(page).toHaveURL(/\/fotos$/);
  });
});
