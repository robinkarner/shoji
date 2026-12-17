// The design states Z1 to Z6 (N187; docs/runde13/n187/SPEZ.md §8.2 and §10; GEMEINSAM „Gestaltung“) as ONE table for the guard
// spec (tests/web/gestaltung-waechter.spec.ts, Z1 to Z5) and the picture sheet (scripts/bildblatt.mjs, all of them): Z1 rest; Z2
// an element chosen with its panel open (Z2b: the panel on the other side, where the view can do both); Z3 writing in a card's
// title, per kind (task, appointment, two lines, with a note, routine, three lines); Z4 the view's menu „Ansicht“ open; Z5 the
// view's mode (board „Bearbeiten“, calendar „Stunden“); Z6 an empty view. A state a device does not have names the reason
// (`missing`), so a gap is never silent.
// Vorbereitung Lauf r27 (Auftrag runde14-1.1-grundlagen „Vor dem Start“ 9; GEMEINSAM „Gestaltung“, „Gebrauch“): Zv the board
// scrolled up past the edge where it loads older weeks (GP-04) and, from there, the calendar (GP-11); the rows „R“ (R1 rest, R2 an
// element chosen) with the test profile „robin“ (Robin's form of data) – both only in the picture sheet, at their own widths.
//
// Node loads this file from scripts/bildblatt.mjs by type stripping: it imports types only and uses erasable TypeScript (no enum,
// no namespace, no parameter properties). Data: the demo data set (public/werbung/daten.json), loaded by the marker the demo server
// sets (`demoMarker`); the ids stay when the data set moves into the current week.

import type { BrowserContext, Locator, Page } from '@playwright/test';

export type ViewKey = 'tagesplan' | 'wochenboard' | 'kalender' | 'pinnwand' | 'dateien' | 'fotos' | 'einstellungen' | 'abgleich' | 'element' | 'dokument';
/** maus: a pointer from 1024 px on; touch: a touch screen from 768 px on (iPad); handy: below 768 px. */
export type Device = 'maus' | 'touch' | 'handy';
export type Scheme = 'dark' | 'light';

export interface StepContext {
  page: Page;
  device: Device;
  /** r14-gf12: a touch screen (tap) – default: every device but „maus“; false for the phone layout with a mouse (600). */
  touch?: boolean;
}

/** One picture or one check point: the state after `run` (a state with sub-states has several). */
export interface Step {
  /** Part of the picture's name: `<view>-<key>-<width>-<scheme>.png` (Z1, Z2, Z3a …). */
  key: string;
  title: string;
  run(ctx: StepContext): Promise<void>;
  /** Leaves the step's own changes (a typed title is discarded with Esc). */
  after?(ctx: StepContext): Promise<void>;
  /** Only on these devices (default: the row's); `stepsFor` leaves the others out. */
  devices?: readonly Device[];
  /**
   * r13-gk4: the picture is taken where the step left the mouse (a pull still held: its draft follows the pointer) – else the
   * picture sheet parks the mouse on an empty spot of the top bar first (`parkPointer`, r14-pr2; no hover in the picture).
   */
  keepPointer?: boolean;
  /**
   * r14-gf12 (requirement 2 „ganz gescrollt“): the picture sheet scrolls this area (its tallest scroll box) page by page after
   * the step's picture and takes one more picture per page (`<key>s2`, `<key>s3` …) until its end.
   */
  scroll?: (ctx: StepContext) => Locator;
}

/** The steps of a row a device takes. */
export function stepsFor(row: StateRow, device: Device): Step[] {
  return row.steps.filter((s) => !s.devices || s.devices.includes(device));
}

export interface StateRow {
  view: ViewKey;
  /** Z1 … Z6 (Z2b: the panel on the other side). */
  state: string;
  title: string;
  /** Start address, loaded fresh for each row. */
  path: string;
  devices: readonly Device[];
  /** Why the state is missing on the other devices (shown by the spec and the picture sheet). */
  missing?: string;
  /**
   * r14-pr2: only on a touch screen – the state comes from a finger (holding); a width of its device with a mouse (600: the phone's
   * layout in a browser window) leaves it out, and the picture sheet lists it as missing with `missing`.
   */
  touchOnly?: boolean;
  /** Before the first load: the details' start side for this row (the test switch of src/dev/panelSideSwitch.ts). */
  panelSide?: Partial<Record<'board' | 'calendar' | 'canvas' | 'dayplan', 'left' | 'right'>>;
  /** Only the picture sheet (Z6) – the guard checks Z1 to Z5. */
  sheetOnly?: boolean;
  /** r14-gf12: what the view shows once it stands, where the view's default (READY) needs the demo data. */
  ready?: string;
  /**
   * Vorbereitung Lauf r27 (GEMEINSAM „Gestaltung“, „Bildblatt“): the widths (keys of WIDTHS) of the picture sheet's default scope for
   * this row – Zv at 1440 and 1180t, the rows R (profile „Robin“) at 2560, 1920, 1440 and 1180t. Without it Z1 and Z2 take every
   * width, the later states 1440.
   */
  widths?: readonly string[];
  /**
   * The picture sheet takes the row in a fresh browser context of its own, after the context's other rows: nothing an earlier row
   * chose and the context keeps (the calendar's „Stunden“ of Z5, its „Tag“ of Zwahl, a panel's side) reaches its picture, so the
   * picture does not depend on the order or the scope (Zv: at 1440 the calendar inherited „Stunden“, at 1180t not).
   */
  ownContext?: boolean;
  /**
   * Vorbereitung Lauf r27 (GEMEINSAM „Gebrauch“, „Profile“): the row's data – the test profile „robin“ (`?seed=robin`,
   * src/core/store/seedRobin.ts) instead of the demo data; the picture sheet takes such rows in a browser context of their own.
   */
  profile?: 'robin';
  steps: readonly Step[];
}

/** The views of the tabs (r13-gk3: with the day plan, A9; r14-ph: six with „Fotos“) and the pages outside them (Z1 only). */
export const VIEWS: readonly ViewKey[] = ['tagesplan', 'wochenboard', 'kalender', 'pinnwand', 'dateien', 'fotos'];
export const PAGES: readonly ViewKey[] = ['einstellungen', 'abgleich', 'element', 'dokument'];

/**
 * Widths of the picture sheet (GEMEINSAM „Gestaltung“): name, viewport, device. `device` names the layout the steps meet (below
 * 768 px the phone's), `touch` and `mobile` the input and the browser where they differ from it (r14-gf12: the iPad mini at 744
 * is a touch screen with the phone's layout, 600 a browser window with a mouse); `extra` widths (r14-gf12 requirement 2: the real
 * formats) only with --voll, --alle or named in --breiten.
 */
export interface Width {
  key: string;
  width: number;
  height: number;
  device: Device;
  touch?: boolean;
  mobile?: boolean;
  extra?: boolean;
}
export const WIDTHS: readonly Width[] = [
  // Vorbereitung Lauf r27 (GEMEINSAM „Gestaltung“, GP-05; N371): the wide screen, a required width
  { key: '2560', width: 2560, height: 1440, device: 'maus' },
  { key: '1920', width: 1920, height: 1080, device: 'maus' },
  { key: '1440', width: 1440, height: 900, device: 'maus' },
  // r14-gf12: Robin's iPad (all his pictures 4:3, Methodik M6) across and upright
  { key: '1366t', width: 1366, height: 1024, device: 'touch', extra: true },
  { key: '1024', width: 1024, height: 768, device: 'maus' },
  { key: '1180t', width: 1180, height: 820, device: 'touch' },
  { key: '1024t', width: 1024, height: 1366, device: 'touch', extra: true },
  // r14-ru (E29): the smallest touch width below 1024 with ↷ in the bar (topbarFit touchRedoFrom: stage 5 needed 996 px with ↷) – a
  // split screen of the iPad across, its height. Since r14-ze („Markdown“, N315) 996 is stage 4 without ↷, which starts at 1005
  { key: '996t', width: 996, height: 820, device: 'touch', extra: true },
  // r14-gf12: the iPhone across (Überläufe Fund 7: the wide layout without its height); r14-fo (E11): below 500 px high the
  // phone's operation – the steps meet the phone's layout
  { key: '844q', width: 844, height: 390, device: 'handy', touch: true, mobile: true, extra: true },
  { key: '820t', width: 820, height: 1180, device: 'touch' },
  // R14-GL3-B3 (Sammelrunde „schluss“ of Los 1.1-GL): the iPad Air / Pro 11 upright – a required width of r14-gl3's sheet
  // (stage 8 with 14 px to spare), only where named
  { key: '834t', width: 834, height: 1194, device: 'touch', extra: true },
  // r14-fo (E11): the iPad's split screen at two thirds – from 768 px and 500 px high the tablet's operation
  { key: '780t', width: 780, height: 820, device: 'touch', extra: true },
  // r14-ru (E29): the narrowest touch layout (stage 7) – ↷ would fit there on its own, but stays away (more width never takes it)
  { key: '768t', width: 768, height: 1024, device: 'touch', extra: true },
  // r14-gf15 (Auftrag GF15 grobe Kriterien): the narrow board (KW column 56 px) with a mouse – the smallest width of the board
  { key: '768', width: 768, height: 1024, device: 'maus', extra: true },
  // r14-gf12: the iPad mini upright and the iPad's split screen (below 768 px the phone's layout at a touch screen)
  { key: '744t', width: 744, height: 1133, device: 'handy', touch: true, mobile: false, extra: true },
  // r14-fo (E11): the iPad's split screen at one half – the phone's operation at a touch screen
  { key: '590t', width: 590, height: 820, device: 'handy', touch: true, mobile: false, extra: true },
  // r14-gf12: a browser window of 600 px with a mouse (the phone's layout, clicked)
  { key: '600', width: 600, height: 900, device: 'handy', touch: false, mobile: false, extra: true },
  { key: '390', width: 390, height: 844, device: 'handy' },
  { key: '360', width: 360, height: 800, device: 'handy' },
];

/** r14-gf12: whether a width is a touch screen and a mobile browser (Width.touch, Width.mobile, else from its device). */
export const touchOf = (w: Pick<Width, 'device' | 'touch'>): boolean => w.touch ?? w.device !== 'maus';
export const mobileOf = (w: Pick<Width, 'device' | 'mobile'>): boolean => w.mobile ?? w.device === 'handy';

const SCENE = '[data-tabscene="active"]';
const ALL: readonly Device[] = ['maus', 'touch', 'handy'];
const WIDE: readonly Device[] = ['maus', 'touch'];

/** The demo server's marker (scripts/serve-werbung.mjs): with it the app loads the demo data set on the first start. */
export async function demoMarker(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => {
    const g = globalThis as unknown as Record<string, unknown>;
    if (!('__APP_WERBUNG__' in g)) g.__APP_WERBUNG__ = { neu: null };
  });
}

/** The details' start side per view (src/dev/panelSideSwitch.ts), before the app's code runs. */
export async function panelSideSwitch(target: Page | BrowserContext, sides: NonNullable<StateRow['panelSide']>): Promise<void> {
  await target.addInitScript((s: NonNullable<StateRow['panelSide']>) => {
    const g = globalThis as unknown as Record<string, unknown>;
    g.__APP_PANEL_SIDE__ = { ...((g.__APP_PANEL_SIDE__ ?? {}) as object), ...s };
  }, sides);
}

/** The page's top bar of the shown view (role toolbar „Kopfzeile“). */
export function topBar(page: Page): Locator {
  return page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"]`);
}

/**
 * r14-pr2 (QW-13): whether the step's input is a finger – the input, not the layout: 600 is the phone's layout with a mouse, a touch
 * event there reaches nothing (the context has no touch) and the steps waited 15 s for what never came.
 */
const touchInput = (ctx: StepContext): boolean => ctx.touch ?? ctx.device !== 'maus';

/**
 * r14-pr2 (P20): where the picture sheet parks the mouse before a picture – an empty spot of the top bar (no control, no text under
 * it), so nothing in the picture shows a hover (at the left edge the pointer lay on the calendar's „Mittags.“ and lit it up). The
 * spot is searched along the bar's middle line from its centre outwards, in steps of 8 px; without a bar or a free spot there the
 * top left corner (2, 2).
 */
export async function parkPointer(page: Page): Promise<{ x: number; y: number }> {
  const spot = await page
    .evaluate((scene) => {
      const bar = document.querySelector(`${scene} [role="toolbar"][aria-label="Kopfzeile"]`);
      if (!bar) return null;
      const r = bar.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return null;
      const control = 'button, a, input, textarea, select, label, [role="button"], [role="tab"], [role="switch"], [role="menuitem"], [role="radio"], [role="checkbox"], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
      const y = Math.round(r.top + r.height / 2);
      const mid = Math.round(r.left + r.width / 2);
      for (let d = 0; d <= r.width / 2; d += 8) {
        for (const x of d === 0 ? [mid] : [mid - d, mid + d]) {
          if (x < r.left + 2 || x > r.right - 2) continue;
          const el = document.elementFromPoint(x, y);
          if (!el || !bar.contains(el) || el.closest(control)) continue;
          // no text under the pointer: the element holds no text of its own
          if ([...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? '').trim() !== '')) continue;
          return { x, y };
        }
      }
      return null;
    }, SCENE)
    .catch(() => null);
  const at = spot ?? { x: 2, y: 2 };
  await page.mouse.move(at.x, at.y);
  return at;
}

/** A click with the mouse, a tap at the touch. */
async function press(ctx: StepContext, target: Locator, position?: { x: number; y: number }): Promise<void> {
  await target.scrollIntoViewIfNeeded({ timeout: 15_000 });
  if (!touchInput(ctx)) await target.click({ ...(position ? { position } : null), timeout: 15_000 });
  else await target.tap({ ...(position ? { position } : null), timeout: 15_000 });
}

/** Lets the app settle after a step: the fonts, the panel's glide (≈ 300 ms) and two frames. */
async function settle(page: Page, ms = 700): Promise<void> {
  await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 4000))]));
  await page.waitForTimeout(ms);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** What the view shows once it stands (the board's cards, the calendar's page, the pinboard's cards, the library). */
const READY: Record<ViewKey, string> = {
  // r14-tp2: the day plan of 1.1 – its head (before: the badge of the page that came later)
  tagesplan: `${SCENE} [data-dayplan="live"] [data-dayhead]`,
  // the week label (the phone's cards carry data-itemid on a box without size)
  wochenboard: 'text=/KW \\d+/',
  kalender: `${SCENE} [data-calpage="current"] [data-itemid]`,
  pinnwand: `${SCENE} [data-canvascard]`,
  dateien: `${SCENE} [data-library]`,
  // r14-ph: the photos page (its badge says the same as the day plan's – the page's own mark)
  fotos: `${SCENE} [data-photos]`,
  einstellungen: 'text=Einstellungen',
  abgleich: 'text=Sync & Geräte',
  element: 'text=Team-Runde',
  dokument: 'text=Fotobuch',
};

/** How long a step waits for what it opened (ms). */
const WAIT = 15_000;

/** Loads `row.path` and waits until the view stands. */
export async function openRow(page: Page, row: StateRow): Promise<void> {
  await page.goto(row.path);
  await page.locator(row.ready ?? READY[row.view]).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(page, 900);
}

/** A board card (wide: the inline card; at the phone the mobile card). */
function boardCard(page: Page, id: string): Locator {
  return page.locator(`${SCENE} [data-itemid="${id}"]`).filter({ visible: true }).first();
}

/** A routine's card of the shown weeks (its id carries the week: `rt-laufen~2026-W41`). */
function routineCard(page: Page, series: string): Locator {
  return page.locator(`${SCENE} [data-itemid^="${series}~"][data-inline="1"]`).filter({ visible: true }).first();
}

const titleField = (page: Page): Locator => page.locator(`${SCENE} textarea[aria-label="Titel bearbeiten"]`).first();

/**
 * Z2 on the board: a press on the card's title chooses it and opens the details – in the flow (from 1328 px) with the title field
 * in the card („selected“, r13-u4); where the details lie over the board and cover the card, the details' own title takes the edit
 * (P10-B1).
 */
async function chooseCard(ctx: StepContext, card: Locator): Promise<void> {
  await press(ctx, card, { x: 24, y: 10 });
  if (ctx.device !== 'handy') await ctx.page.locator(`${SCENE} textarea[aria-label="Titel bearbeiten"], ${SCENE} [data-panel="details"]`).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page);
}

/** r14-tp2 (Z2, Z2b): the day plan's details, opened by the address ?item= (the timeline with its elements comes with TP3). */
async function dayPlanDetails(ctx: StepContext): Promise<void> {
  await ctx.page.locator(`${SCENE} [data-side="details"][data-sidestate="open"] [data-panel="details"]`).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page);
}

/** r14-dz: the shown details – the panel beside or over the view, at the phone the item's page. */
function shownDetails(ctx: StepContext): Locator {
  return ctx.page.locator(ctx.device === 'handy' ? '[data-panel="details"]' : `${SCENE} [data-panel="details"], ${SCENE} [data-overlay="details"]`).filter({ visible: true }).first();
}

/** r14-dz: the details' scroll box moved so that `y` (a function of the box and the details) stands at its top, then settled. */
async function scrollDetails(ctx: StepContext, to: 'end' | 'repeat' | 'exceptions'): Promise<void> {
  const details = shownDetails(ctx);
  await details.waitFor({ state: 'visible', timeout: WAIT });
  await details.evaluate((root, where) => {
    const boxes = [root, ...root.querySelectorAll<HTMLElement>('*')].filter((n) => /auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight + 1);
    const box = boxes.sort((a, b) => b.scrollHeight - a.scrollHeight)[0];
    if (!box) return;
    const mark = where === 'end' ? null : root.querySelector<HTMLElement>(where === 'repeat' ? '[data-repeat]' : '[data-routineexceptions]');
    // the exceptions with the grid above them in the middle, else 120 px from the top
    const gap = where === 'exceptions' ? box.clientHeight / 2 : 120;
    box.scrollTop = mark ? box.scrollTop + mark.getBoundingClientRect().top - box.getBoundingClientRect().top - gap : box.scrollHeight;
  }, to);
  await settle(ctx.page, 500);
}

/** r14-dz (Z2d1): the details from „Zeit“ to their end in view. */
async function detailsToEnd(ctx: StepContext): Promise<void> {
  await scrollDetails(ctx, 'end');
}

/** r14-dz (Z2d2): a routine's details with „Wiederholen“ (its rows, the grid) near the top. */
async function detailsToRepeat(ctx: StepContext): Promise<void> {
  await scrollDetails(ctx, 'repeat');
}

/**
 * r14-nf (Zausn, E66): the details of the routine „Laufen“ with its two future exceptions in the demo data (23.12. and 15.1.) – from
 * 768 px beside the board, at the phone the item's page of the shown week.
 */
async function routineExceptions(ctx: StepContext): Promise<void> {
  const page = ctx.page;
  if (ctx.device === 'handy') {
    const week = await page.evaluate(
      () => [...document.querySelectorAll<HTMLElement>('[data-tabscene="active"] [data-mpage]')].find((el) => !el.closest('[aria-hidden="true"]') && Math.abs(el.getBoundingClientRect().left) < 60)?.dataset.mpage,
    );
    await page.goto(`/item/rt-laufen~${week}`);
  } else await chooseCard(ctx, routineCard(page, 'rt-laufen'));
  // the routine's rows mount once the details stand open
  await shownDetails(ctx).locator('[data-routineexceptions]').waitFor({ state: 'visible', timeout: WAIT });
  await scrollDetails(ctx, 'exceptions');
}

/** r14-dz (Z2d3): the duration's choice open (E45 „45 min ˅“); before DZ the details ended with the duration chips. */
async function durationChoiceOpen(ctx: StepContext): Promise<void> {
  await scrollDetails(ctx, 'end');
  const choice = shownDetails(ctx).getByRole('button', { name: /^Dauer, / }).first();
  if ((await choice.count()) === 0) return;
  await press(ctx, choice);
  await ctx.page.getByRole('menu', { name: 'Dauer' }).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page, 300);
}

/**
 * Z3: the title in the card „writes“ – Ende puts the caret at the end without changing the text (titlePress: a key that writes).
 * The rows of Z3 open the details on the right: the overlay (below 1328 px) then lies beside the card, never over it.
 */
async function writeIn(ctx: StepContext, card: Locator): Promise<void> {
  // r14-et (N310, L-78): one press writes on every device – the second tap at the touch (r14-al1, E40 (2)) is gone
  await press(ctx, card, { x: 24, y: 10 });
  await titleField(ctx.page).waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page);
  await ctx.page.keyboard.press('End');
  await settle(ctx.page, 300);
}

/** Esc ends the writing and discards it (InlineTitle); the second Esc closes the details, so the next card is free. */
async function discard(ctx: StepContext): Promise<void> {
  await ctx.page.keyboard.press('Escape');
  await settle(ctx.page, 200);
  await ctx.page.keyboard.press('Escape');
  await settle(ctx.page, 400);
}

/**
 * Z4: the page's menu „Ansicht“ – r13-gk3: the bar's one menu button (SPEZ N187 §3.1, `data-viewmenu`) in every view and width;
 * `button` instead: another button of the scene by its name (the pinboards' island, the phone's view switcher).
 */
async function openViewMenu(ctx: StepContext, button?: RegExp): Promise<void> {
  const opener = button ? ctx.page.locator(SCENE).getByRole('button', { name: button }) : topBar(ctx.page).locator('[data-viewmenu]');
  await press(ctx, opener.filter({ visible: true }).first());
  await ctx.page.getByRole('menu').filter({ visible: true }).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page, 400);
}

/**
 * The calendar's hours (Z5, V1s): the head's switch where it stands; r14-ka1 (requirement 5) where the head has no room for it (the
 * phone at 390 and 360, the one row across) the row „Raster“ of the menu „Ansicht“, which then closes again.
 */
async function calendarHours(ctx: StepContext): Promise<void> {
  const page = ctx.page;
  const inHead = page.locator(`${SCENE} [data-calhead]`).getByRole('button', { name: 'Stunden anzeigen', exact: true });
  if ((await inHead.count()) > 0) {
    await press(ctx, inHead);
    await page.locator(`${SCENE} [data-calhead] [role="button"][aria-label="Stunden anzeigen"][aria-pressed="true"]`).waitFor({ state: 'visible', timeout: WAIT });
  } else {
    await openViewMenu(ctx);
    const row = page.getByRole('menu', { name: 'Ansicht', exact: true }).getByRole('menuitemradio', { name: 'Stunden anzeigen', exact: true });
    await press(ctx, row);
    await page.locator('[role="menuitemradio"][aria-label="Stunden anzeigen"][aria-checked="true"]').first().waitFor({ state: 'visible', timeout: WAIT });
    await page.keyboard.press('Escape');
    // the focus goes back to the menu's button when the menu has closed – at rest the picture shows no focus ring there.
    // Nachbesserung R14-KA1-G4: blurred only once the menu is gone (blurred at once, the closing menu gave the focus back after it)
    await page.getByRole('menu', { name: 'Ansicht', exact: true }).waitFor({ state: 'hidden', timeout: WAIT });
    await settle(page, 300);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  }
  await settle(page);
}

/**
 * r14-mt (Auftrag runde14-1.0.2-teil-c Paket MT, E26, E24): an element held at the touch until it lifts (its ghost shows) and let go
 * without a move – its menu opens at it. One finger over CDP, 24 px into the element in its middle (beside the checkbox).
 */
async function holdMenu(ctx: StepContext, el: Locator): Promise<void> {
  const page = ctx.page;
  await el.scrollIntoViewIfNeeded({ timeout: WAIT });
  const b = await el.boundingBox();
  if (!b) throw new Error('kein Element zum Halten');
  const at = { x: b.x + Math.min(24, b.width / 3), y: b.y + b.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, id: 1 }] });
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0), undefined, { timeout: WAIT, polling: 'raf' });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
  await page.getByRole('menu', { name: /^Element:/ }).waitFor({ state: 'visible', timeout: WAIT });
  await settle(page, 500);
}
const closeMenu = (ctx: StepContext): Promise<void> => ctx.page.keyboard.press('Escape').then(() => settle(ctx.page, 300));

/** r14-al1: the board's week `offset` weeks after the current one (the current row holds the KW focus target). */
async function weekAfterCurrent(page: Page, offset: number): Promise<string> {
  return page.evaluate(
    ({ scene, offset: n }) => {
      const cur = document.querySelector(`${scene} [data-focustarget="kwcurrent"]`)?.closest('[data-boardweek]')?.getAttribute('data-boardweek') ?? '';
      const weeks = [...new Set([...document.querySelectorAll(`${scene} [data-boardweek]`)].map((e) => e.getAttribute('data-boardweek') ?? ''))].filter(Boolean).sort();
      const i = Math.max(0, weeks.indexOf(cur));
      return weeks[Math.min(weeks.length - 1, i + n)] ?? '';
    },
    { scene: SCENE, offset },
  );
}

/**
 * r14-al1 (E47, N283; the mock-up `.werkstatt/varianten-teil-d/anlegen/1-wochenboard-hell.png`): a tap or click on the free
 * area of a cell – with the mouse KW +2 · Sport with its row 330 px from the top (as the mock-up), at the touch KW +1 · Familie &
 * Freunde – below its last card, above its foot.
 */
async function chooseFreeArea(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  const mouse = !(ctx.touch ?? ctx.device !== 'maus');
  const week = await weekAfterCurrent(page, mouse ? 2 : 1);
  const key = `${week}/${mouse ? 'sp-sport' : 'sp-freunde'}`;
  if (mouse) {
    await page.evaluate(
      ({ scene, week: w }) => {
        const row = document.querySelector(`${scene} [data-boardweek="${w}"]`);
        let box = row?.parentElement ?? null;
        while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
        if (row && box) box.scrollTop += row.getBoundingClientRect().top - 330;
      },
      { scene: SCENE, week },
    );
    await settle(page, 500);
  }
  const p = await page.evaluate(
    ({ scene, key: k }) => {
      const cell = document.querySelector(`${scene} [data-boardcell][data-addcell="${k}"]`);
      if (!cell) return null;
      const c = cell.getBoundingClientRect();
      let bottom = c.top;
      for (const e of document.querySelectorAll(`${scene} [data-itemid]`)) {
        const r = e.getBoundingClientRect();
        if (r.width > 0 && r.left >= c.left - 1 && r.right <= c.right + 1 && r.top >= c.top - 1 && r.bottom <= c.bottom + 1) bottom = Math.max(bottom, r.bottom);
      }
      return { x: Math.round(c.left + c.width / 2), y: Math.round((bottom + c.bottom - 56) / 2) };
    },
    { scene: SCENE, key },
  );
  if (!p) throw new Error(`Zelle ${key} nicht gefunden`);
  if (mouse) await page.mouse.click(p.x, p.y);
  else await page.touchscreen.tap(p.x, p.y);
  await settle(page);
}

/** r14-al1 (E48): the one „+“ pressed – its sheet „Neu“ (until r14-al1 the pair's „+“ and its column choice). */
async function openNewSheet(ctx: StepContext): Promise<void> {
  const plus = ctx.page.locator(`${SCENE} [data-createfab="task"] [role="button"]`).filter({ visible: true }).first();
  await press(ctx, plus);
  await settle(ctx.page);
}

/**
 * r14-al2 (E51, N283; the mock-up `.werkstatt/varianten-teil-d/anlegen/2-kalender-dunkel.png`,
 *): a click or tap on the free area of „Nachmittag“ – the sixth shown day (Saturday in the week) or, fewer shown, the
 * last – at the middle of the range, else the nearest free point; the ghost with „Aufgabe“, „Termin“ and the column's chip.
 */
async function chooseCalendarPlace(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  const p = await page.evaluate((scene) => {
    const w = window.innerWidth;
    const ranges = [...document.querySelectorAll(`${scene} [data-calpage="current"] [aria-label="Nachmittag"]`)]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.left >= 0 && r.right <= w + 1)
      .sort((a, b) => a.left - b.left);
    const r = ranges[Math.min(5, ranges.length - 1)];
    if (!r) return null;
    const x = Math.round(r.left + r.width / 2);
    const free = (y: number) => !!document.elementFromPoint(x, y)?.closest('[data-calfree]');
    const mid = Math.round(r.top + r.height / 2);
    for (let d = 0; d < r.height / 2; d += 4) {
      if (free(mid + d)) return { x, y: mid + d };
      if (free(mid - d)) return { x, y: mid - d };
    }
    return null;
  }, SCENE);
  if (!p) throw new Error('keine freie Stelle in „Nachmittag“ gefunden');
  if (!(ctx.touch ?? ctx.device !== 'maus')) await page.mouse.click(p.x, p.y);
  else await page.touchscreen.tap(p.x, p.y);
  await page.locator(`${SCENE} [data-createspot]`).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(page);
}

/** r14-ak (E62): a press on the free area at `p`; the bar of the chosen place stands. */
async function chooseAt(ctx: StepContext, p: { x: number; y: number } | null, what: string): Promise<void> {
  if (!p) throw new Error(`keine freie Stelle: ${what}`);
  if (!(ctx.touch ?? ctx.device !== 'maus')) await ctx.page.mouse.click(p.x, p.y);
  else await ctx.page.touchscreen.tap(p.x, p.y);
  await ctx.page.locator(`${SCENE} [data-createspot]`).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page);
}

/**
 * r14-ak (E62): the free point nearest to the foot of an area of the sixth shown day (Saturday in the week; fewer shown: the last day)
 * – `allDay`: its cell of the row „Ganztägig“, else its range „Vormittag“; a day with an element in the area goes before.
 */
async function freeFootOf(page: Page, allDay: boolean): Promise<{ x: number; y: number } | null> {
  return page.evaluate(
    ({ scene, allDay: cells }) => {
      const w = window.innerWidth;
      const seen = (e: Element) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.left >= 0 && r.right <= w + 1;
      };
      const row = document.querySelector(`${scene} [data-alldayrow]`)?.getBoundingClientRect();
      // the all-day cells by their day's head; the ranges by their name
      const areas = cells
        ? [...document.querySelectorAll(`${scene} [data-alldayrow] [data-calpage="current"] > *`)].filter(seen).map((e) => ({ e, r: e.getBoundingClientRect() }))
        : [...document.querySelectorAll(`${scene} [data-calpage="current"] [aria-label="Vormittag"]`)].filter(seen).map((e) => ({ e, r: e.getBoundingClientRect() }));
      areas.sort((a, b) => a.r.left - b.r.left);
      const order = [...areas.slice(5, 6), ...[...areas].reverse()];
      const pick = order.find((a) => a.e.querySelector('[data-itemid]')) ?? order[0];
      if (!pick) return null;
      const x = Math.round(pick.r.left + pick.r.width / 2);
      const bottom = cells && row ? Math.min(row.bottom, pick.r.bottom) : pick.r.bottom;
      for (let y = Math.floor(bottom) - 1; y > pick.r.top; y -= 1) if (document.elementFromPoint(x, y)?.closest('[data-calfree]')) return { x, y };
      return null;
    },
    { scene: SCENE, allDay },
  );
}

/** r14-ak (E62): „Stunden“, 15 min before the first block in view with free room over it („Kundentermin“ where it shows). */
async function chooseBeforeBlock(ctx: StepContext): Promise<void> {
  await calendarHours(ctx);
  const p = await ctx.page.evaluate((scene) => {
    const tick = (h: string) => [...document.querySelectorAll(`${scene} *`)].find((e) => e.childElementCount === 0 && e.textContent === h)?.getBoundingClientRect().top;
    const a = tick('13:00');
    const b = tick('14:00');
    if (a === undefined || b === undefined) return null;
    const quarter = (b - a) / 4;
    const row = document.querySelector(`${scene} [data-alldayrow]`)?.getBoundingClientRect();
    const blocks = [...document.querySelectorAll(`${scene} [data-calpage="current"] [data-itemid]`)]
      .map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.left >= 0 && r.right <= window.innerWidth + 1 && r.top > (row?.bottom ?? 0) + 2 * quarter && r.bottom < window.innerHeight);
    blocks.sort((x, y) => Number(!x.e.textContent?.includes('Kundentermin')) - Number(!y.e.textContent?.includes('Kundentermin')) || x.r.left - y.r.left);
    for (const { r } of blocks) {
      const at = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top - quarter / 2) };
      if (document.elementFromPoint(at.x, at.y)?.closest('[data-calfree]')) return at;
    }
    return null;
  }, SCENE);
  await chooseAt(ctx, p, 'kurz vor einem Block in „Stunden“');
}

/** r14-al2 (E51): the chosen place's column chip pressed – its menu of the columns. */
async function openSpotColumnMenu(ctx: StepContext): Promise<void> {
  await chooseCalendarPlace(ctx);
  await press(ctx, ctx.page.locator(`${SCENE} [data-createspot] [data-createcolumn]`).first());
  await ctx.page.getByRole('menu', { name: 'Spalte' }).waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page, 400);
}

/** r14-al1 (E49): at the phone an empty section in view – the next weeks are paged through until one shows. */
async function emptySection(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  // only the shown page counts – the pager keeps the neighbour weeks' pages beside it (visible to Playwright, outside the window)
  const shownEmpty = (): Promise<boolean> =>
    page.evaluate((scene) => {
      const w = window.innerWidth;
      return [...document.querySelectorAll(`${scene} [data-emptysection], ${scene} [data-emptyadds]`)].some((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.left >= 0 && r.right <= w;
      });
    }, SCENE);
  for (let i = 0; i < 8 && !(await shownEmpty()); i++) {
    await press(ctx, page.locator(SCENE).getByRole('button', { name: 'Folgewoche', exact: true }).first());
    await settle(page, 600);
  }
  await settle(page, 600);
  // only the page's own vertical scroll: scrollTop of the section's vertical scroller (scrollIntoView would move the pager's track
  // sideways as well)
  await page.evaluate((scene) => {
    const w = window.innerWidth;
    const e = [...document.querySelectorAll(`${scene} [data-emptysection], ${scene} [data-emptyadds]`)].find((x) => {
      const r = x.getBoundingClientRect();
      return r.width > 0 && r.left >= 0 && r.right <= w;
    });
    let box = e?.parentElement ?? null;
    while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
    if (e && box) box.scrollTop += e.getBoundingClientRect().top - window.innerHeight / 2;
  }, SCENE);
  await settle(page);
}
/**
 * The card the hold takes: wide the board's „Team-Runde“, at the phone the first card wholly in view below the bars (its body
 * carries the title; the cards at the top lie under the phone's head).
 */
async function heldCard(ctx: StepContext): Promise<Locator> {
  if (ctx.device !== 'handy') return boardCard(ctx.page, 'el-team-runde');
  const cards = ctx.page.locator(`${SCENE} [role="button"]:has([data-cardtitle])`).filter({ visible: true });
  await cards.first().waitFor({ state: 'visible', timeout: WAIT });
  const vp = ctx.page.viewportSize() ?? { width: 390, height: 844 };
  // Sammelrunde Los 1.0.2-C (R14-MW-B4): the margins under the head and above the bottom bars grow with the window – the phone held
  // across (390 high) has no card 160 px from both edges
  const margin = Math.min(160, Math.round(vp.height * 0.22));
  // the pager keeps the neighbour weeks' pages beside the shown one: only a card wholly inside the window
  for (const c of await cards.all()) {
    const b = await c.boundingBox();
    if (b && b.x >= 0 && b.x + b.width <= vp.width && b.y >= margin && b.y + b.height <= vp.height - margin) return c;
  }
  return cards.first();
}
const HOLD_MISSING = 'mit der Maus öffnet der Rechtsklick dasselbe Menü am Zeiger (unverändert, E26)';

/**
 * r14-hw (E38; N215-7, N273): at the phone an element held until it lifts and pulled to the right – the strips of the
 * neighbour weeks have slid in over both edges of the page. The finger stops 8 px before the right edge zone (EDGE.activeWidth
 * 44 px from the page's edge, the page measured: across it stands between the safe areas), so no week turns, and stays down for
 * the picture (`heldTouch`); `heldDragEnd` cancels with Esc and lifts it (nothing moved).
 */
async function liftToRightEdge(ctx: StepContext): Promise<void> {
  const page = ctx.page;
  const el = await heldCard(ctx);
  await el.scrollIntoViewIfNeeded({ timeout: WAIT });
  const b = (await el.boundingBox())!;
  const at = { x: b.x + Math.min(40, b.width / 3), y: b.y + b.height / 2 };
  const pageRight = await page.evaluate(() => {
    const shown = [...document.querySelectorAll<HTMLElement>('[data-mpage]')].map((p) => p.getBoundingClientRect()).find((r) => r.width > 0 && r.left > -2 && r.left < innerWidth / 2);
    return shown ? shown.right : innerWidth;
  });
  const to = { x: pageRight - 52, y: at.y };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, id: 1 }] });
  await page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].some((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0), undefined, { timeout: WAIT, polling: 'raf' });
  for (let i = 1; i <= 12; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + ((to.x - at.x) * i) / 12, y: at.y, id: 1 }] });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  }
  heldTouch = {
    send: async () => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await cdp.detach();
    },
  };
  await settle(page, 400);
}

/** r14-hw: the held drag of `liftToRightEdge` cancelled (Esc) and the finger lifted – the element back at its place. */
async function heldDragEnd(ctx: StepContext): Promise<void> {
  await ctx.page.keyboard.press('Escape');
  if (heldTouch) {
    const held = heldTouch;
    heldTouch = undefined;
    await held.send('touchEnd');
  }
  await settle(ctx.page, 500);
}

/**
 * r14-hw (E43; SA-N2): the week picker of the board – at the phone a tap on the week title in the head („KW 48“), from 768 px a
 * press on the corner „WOCHE“; both named „Woche wählen …“. The window is the calendar's („Springen zu“).
 */
async function openWeekPicker(ctx: StepContext): Promise<void> {
  const page = ctx.page;
  await press(ctx, page.locator(SCENE).getByRole('button', { name: /^Woche wählen/ }).filter({ visible: true }).first());
  await page.locator('[role="dialog"][aria-label="Woche wählen"]').first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(page, 400);
}

/** r14-kw (KE6): the same window of the calendar, under its title; `mode`: the view switch's word pressed first. */
async function openCalendarPicker(ctx: StepContext, mode?: 'Tag' | 'Woche'): Promise<void> {
  const page = ctx.page;
  if (mode) {
    await press(ctx, page.locator(SCENE).getByRole('button', { name: mode, exact: true }).filter({ visible: true }).first());
    await settle(page);
  }
  await press(ctx, page.locator(SCENE).getByRole('button', { name: /^Woche oder Tag wählen/ }).filter({ visible: true }).first());
  await page.locator('[role="dialog"][aria-label="Woche oder Tag wählen"]').first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(page, 400);
}

/**
 * r14-mw (Auftrag runde14-1.0.2-teil-c Paket MW, E25): the sheet „Verschieben nach“ of `el` – with the mouse its right click, at the
 * touch its hold (Paket MT), then the menu's row „Verschieben nach …“; the pinboard from its card menu (`menu` open already).
 */
async function moveSheet(ctx: StepContext, el?: Locator): Promise<void> {
  const page = ctx.page;
  if (el) {
    // r14-pr2: the input decides (600: the phone's layout with a mouse – its right click, like the app's mouse everywhere)
    if (!touchInput(ctx)) {
      await el.scrollIntoViewIfNeeded({ timeout: WAIT });
      await el.click({ button: 'right', position: { x: 12, y: 12 }, timeout: WAIT });
      await page.getByRole('menu', { name: /^Element:/ }).waitFor({ state: 'visible', timeout: WAIT });
    } else {
      await holdMenu(ctx, el);
    }
  }
  await press(ctx, page.getByRole('menuitem', { name: 'Verschieben nach …' }).filter({ visible: true }).first());
  await page.getByRole('dialog', { name: 'Verschieben nach', exact: true }).waitFor({ state: 'visible', timeout: WAIT });
  await settle(page, 400);
}

/** Opens the menu „Ansicht“ and presses its row `row` (a command closes it, a switch leaves it open). */
async function viewMenuRow(ctx: StepContext, row: string): Promise<void> {
  await openViewMenu(ctx);
  await press(ctx, ctx.page.getByRole('menu', { name: 'Ansicht' }).filter({ visible: true }).locator('[role^="menuitem"]').filter({ hasText: row }).first());
}

/**
 * A calendar block of the shown page: by id, or the n-th block in view (the phone's day or three days hold other items than the
 * week; a block of the day grid carries data-calhover).
 */
function calendarBlock(page: Page, id: string | number): Locator {
  const all = page.locator(`${SCENE} [data-calpage="current"] [data-itemid]${typeof id === 'string' ? `[data-itemid="${id}"]` : '[data-calhover]'}`).filter({ visible: true });
  return typeof id === 'string' ? all.first() : all.nth(id);
}

/**
 * r14-pr2 (QW-13): a block pressed on its title – left in its first line, not in its middle: a narrow chip of the day row (744 touch)
 * carries its arrow „Weiter nach …“ over its middle, and a tap there went to the arrow (Playwright: „intercepts pointer events“).
 */
async function pressTitle(ctx: StepContext, el: Locator): Promise<void> {
  await el.scrollIntoViewIfNeeded({ timeout: WAIT });
  const b = await el.boundingBox();
  await press(ctx, el, b ? { x: Math.min(16, b.width / 4), y: Math.min(12, b.height / 2) } : undefined);
}

/** Z2 in the calendar: the block's card, then its „Details“ – the panel (wide) or the details' page (phone). */
async function calendarDetails(ctx: StepContext, id: string | number): Promise<void> {
  await press(ctx, calendarBlock(ctx.page, id));
  const card = ctx.page.locator(`${SCENE} [data-detailcard]`).first();
  await card.waitFor({ state: 'visible', timeout: 15_000 });
  await press(ctx, card.getByRole('button', { name: 'Details', exact: true }));
  await settle(ctx.page);
}

/** Z2 on the pinboard: a card chosen; with the mouse the key I opens its details. */
async function pinboardDetails(ctx: StepContext): Promise<void> {
  const card = ctx.page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).first();
  // r13-gk2: the card's lower corner – the upper one may lie under the island of the pinboards (top left of the area)
  const box = await card.boundingBox();
  await press(ctx, card, { x: 20, y: Math.max(20, (box?.height ?? 40) - 20) });
  if (ctx.device === 'maus') {
    await ctx.page.keyboard.press('i');
    await ctx.page.locator(`${SCENE} [data-overlay="details"], ${SCENE} [data-panel="details"]`).first().waitFor({ state: 'visible', timeout: 15_000 });
  }
  await settle(ctx.page);
}

/**
 * Nachbesserung r14-sl1 (R14-SL1-B4): the rows „Z2 breit“ and „Z2b breit“ of the pinboard – its panel open on every device: with the
 * mouse the key I (pinboardDetails), at the touch the chosen card's „⋯ › Details“. Open already (the step before): nothing to do.
 */
async function pinboardPanel(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  if ((await page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`).count()) > 0) return;
  await pinboardDetails(ctx);
  if (ctx.device === 'maus') return;
  const id = await page.locator(`${SCENE} [data-canvascard][data-chosen="1"]`).first().getAttribute('data-canvascard', { timeout: WAIT });
  await press(ctx, page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' }).first());
  await press(ctx, page.getByRole('menuitem', { name: /^Details/ }).filter({ visible: true }).first());
  await page.locator(`${SCENE} [data-overlay="details"][data-overlaystate="open"]`).waitFor({ state: 'visible', timeout: WAIT });
  await settle(page);
}

/**
 * r14-mf (E24): the card menu of the first element card in view – with mouse and touch from the chosen card's „⋯“ (beside, under or
 * over the card, never on it); on the phone a tap opens the card's page, whose head carries the „⋯“ („Kartenmenü“, under the button).
 */
async function pinboardCardMenu(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  // the first element card wholly in the window (the canvas does not scroll a card into view)
  const cards = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).filter({ visible: true });
  const vp = page.viewportSize()!;
  let card = cards.first();
  for (const c of await cards.all()) {
    const b = await c.boundingBox();
    if (b && b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width && b.y + b.height <= vp.height) {
      card = c;
      break;
    }
  }
  const box = await card.boundingBox();
  await press(ctx, card, { x: 20, y: Math.max(20, (box?.height ?? 40) - 20) });
  if (ctx.device === 'handy') {
    await page.waitForTimeout(400); // the route's opening window (D12)
    await press(ctx, page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first());
  } else {
    const id = await card.getAttribute('data-canvascard', { timeout: WAIT });
    await press(ctx, page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' }).first());
  }
  await page.getByRole('menu', { name: /^Karte:/ }).waitFor({ state: 'visible', timeout: WAIT });
  await settle(page, 300);
}

/** r14-kw (Z4z): the fields of the first element card in view – a day and the second time range chosen –, „Zeitbereich“ open. */
async function cardRangeMenu(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  const vp = page.viewportSize()!;
  let card = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).filter({ visible: true }).first();
  for (const c of await page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`).filter({ visible: true }).all()) {
    const b = await c.boundingBox();
    if (b && b.x >= 0 && b.y >= 0 && b.x + b.width <= vp.width && b.y + b.height <= vp.height) {
      card = c;
      break;
    }
  }
  const box = await card.boundingBox();
  await press(ctx, card, { x: 20, y: Math.max(20, (box?.height ?? 40) - 20) });
  const id = await card.getAttribute('data-canvascard', { timeout: WAIT });
  const chip = page.locator(`${SCENE} [data-cardfields="${id}"]`).getByRole('button', { name: /^Felder: / });
  const choose = async (row: RegExp, pick?: number): Promise<void> => {
    await press(ctx, chip);
    await press(ctx, page.getByRole('menuitem', { name: row }).filter({ visible: true }).first());
    if (pick === undefined) return;
    await press(ctx, page.getByRole('menu').filter({ visible: true }).last().getByRole('menuitemradio').nth(pick));
    await settle(page, 300);
  };
  await choose(/^Tag/, 4);
  await choose(/^Zeitbereich/, 1);
  await choose(/^Zeitbereich/);
  await page.getByRole('menuitemradio').first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(page, 300);
}

/**
 * Z5c on the pinboard (r13-gk4, SPEZ §10 „Werkzeug Pfeil mit Entwurf“): the tool „Pfeil“ on; with the mouse a pull from the note
 * „Wer fährt mit?“ held over „Nicht vergessen“ (the mock-up's pair; else the first two cards in view) – the picture shows the
 * dashed draft, the target's ring and its snap point; at the touch a tap shows the four points of the card.
 */
async function arrowTool(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  await press(ctx, page.locator(`${SCENE} [data-canvasisland="tools"]`).getByRole('button', { name: 'Pfeil', exact: true }));
  const cards = page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true });
  const named = async (text: string) => {
    const c = cards.filter({ hasText: text }).first();
    return (await c.count()) > 0 && (await c.boundingBox()) ? c : undefined;
  };
  const from = (await named('Wer fährt mit')) ?? cards.first();
  const box = (await from.boundingBox())!;
  // r14-pr2: the input decides (600 has the phone's layout and a mouse: the mouse's pull)
  if (touchInput(ctx)) {
    // a tap at the card's place: in the tool its pad lies over it (CanvasEdgeTools PullPad) – the card itself takes no tap
    await page.touchscreen.tap(box.x + Math.min(40, box.width / 2), box.y + Math.min(20, box.height / 2));
    await settle(page, 300);
    return;
  }
  const to = (await named('Nicht vergessen')) ?? cards.nth(1);
  const target = (await to.boundingBox())!;
  const a = { x: box.x + box.width - 12, y: box.y + box.height / 2 };
  const b = { x: target.x + 24, y: target.y + target.height / 2 };
  await page.mouse.move(a.x, a.y);
  // the card under the mouse shows its points, then the press (a hand takes a moment, too); r14-pr2: the phone's layout (600 with a
  // mouse) shows them at the touched card only – the press goes to the card's pad (PullPad) without them
  if (ctx.device === 'maus') await page.locator(`${SCENE} [data-edgepoint]`).first().waitFor({ state: 'visible', timeout: WAIT });
  else await settle(page, 200);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(a.x + ((b.x - a.x) * i) / 12, a.y + ((b.y - a.y) * i) / 12);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
  }
  await settle(page, 200);
}

/** After Z5c: Esc takes the pull back (nothing is connected), the button goes up, a second Esc ends the tool. */
async function arrowToolEnd(ctx: StepContext): Promise<void> {
  if (!touchInput(ctx)) {
    await ctx.page.keyboard.press('Escape');
    await ctx.page.mouse.up();
  }
  await ctx.page.keyboard.press('Escape');
}

/** r14-pw: a pinboard card by its text (the demo data's pair of the mock-up), visible in the window. */
async function pinboardCard(ctx: StepContext, text: string): Promise<Locator> {
  const card = ctx.page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).filter({ hasText: text }).first();
  await card.waitFor({ state: 'visible', timeout: WAIT });
  return card;
}

/**
 * r14-pw (Auftrag runde14-1.0.2-teil-c Paket PW, E27; the mock-up's scene „pfeil“): a connection from „Nicht vergessen“ to
 * „Wer fährt mit?“ over „⋯ › Verbinden mit …“ – its head ends at the right edge of „Wer fährt mit?“ (the line to „Hütte suchen“
 * leaves its bottom edge) – then „Wer fährt mit?“ chosen: its pills stand beside the free middles. `after` takes the connection back.
 */
async function pinboardArrowRight(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  // Sammelrunde Los 1.0.2-C (R14-PW-B7): the camera of a first visit (the start view, 80 % at 768–1439 px) – after Z2 in the same
  // run the remembered camera had moved and „Nicht vergessen“ reached out of the window at 820t. The remembered view is forgotten
  // (its flag; written VIEW_SAVE_MS after the last move) and the page loaded again
  await settle(page, 400);
  await page.evaluate(
    (key) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('settings', 'readwrite');
          tx.objectStore('settings').delete(key);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    'canvas.viewport.canvas-allgemein',
  );
  await page.reload();
  await page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(page, 900);
  const from = await pinboardCard(ctx, 'Nicht vergessen');
  const to = await pinboardCard(ctx, 'Wer fährt mit');
  const fb = (await from.boundingBox())!;
  await press(ctx, from, { x: 20, y: Math.max(20, fb.height - 20) });
  const id = await from.getAttribute('data-canvascard', { timeout: WAIT });
  await press(ctx, page.locator(`${SCENE} [data-cardmenu="${id}"]`).getByRole('button', { name: 'Kartenmenü' }).first());
  await press(ctx, page.getByRole('menuitem', { name: 'Verbinden mit …' }).filter({ visible: true }).first());
  await page.locator('[data-connecthint]').waitFor({ state: 'visible', timeout: WAIT });
  const tb = (await to.boundingBox())!;
  await press(ctx, to, { x: 20, y: Math.max(20, tb.height - 20) });
  await page.locator('[data-connecthint]').waitFor({ state: 'hidden', timeout: WAIT });
  await settle(page, 300);
  // let go of the new connection, then choose the card (a single press, after the double-tap window)
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await press(ctx, to, { x: 20, y: Math.max(20, tb.height - 20) });
  await settle(page);
}

/** The finger of the held pull (CDP) between `run` and `after` of the state „Ziehen der rechten Pille“. */
let heldTouch: { send(type: 'touchEnd'): Promise<void> } | undefined;

/**
 * r14-pw (E27, E28; the mock-up's scene „ziehen“): the element card „Hütte suchen“ chosen and its right pill pulled 400 world units
 * to the right (past the old limit 480 – without a sync target the write limit is 4000), held for the picture: with the mouse the
 * button stays down, at the touch the finger (CDP). `after` lets go and takes the size back (Strg+Z).
 */
async function pinboardPullRight(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  const card = await pinboardCard(ctx, 'Hütte suchen');
  const cb = (await card.boundingBox())!;
  await press(ctx, card, { x: 20, y: Math.max(20, cb.height - 20) });
  await settle(page, 300);
  const id = await card.getAttribute('data-canvascard', { timeout: WAIT });
  // the right pill (before r14-pw the corner grip of GK4)
  const grip = page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grip="width"], ${SCENE} [data-cardcontrols="${id}"] [data-grip="corner"]`).first();
  await grip.waitFor({ state: 'visible', timeout: WAIT });
  const pill = page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-grippill]`).first();
  const g = (await pill.boundingBox()) ?? (await grip.boundingBox())!;
  const zoom = cb.width / (await card.evaluate((el) => (el as HTMLElement).offsetWidth || 1));
  // from the pill's middle with the mouse and the finger alike (R14-PW-G1: the right band lies above the circle's hit up to the drawn
  // circle, and the press stays in the band – before, the finger had to take the band above the circle)
  const a = { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  const vp = page.viewportSize()!;
  const b = { x: Math.min(vp.width - 24, a.x + 400 * zoom), y: a.y };
  if (ctx.device === 'maus') {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 16; i++) {
      await page.mouse.move(a.x + ((b.x - a.x) * i) / 16, a.y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    }
  } else {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...a, id: 1 }] });
    for (let i = 1; i <= 16; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: a.x + ((b.x - a.x) * i) / 16, y: a.y, id: 1 }] });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    }
    heldTouch = {
      send: async () => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
      },
    };
  }
  await settle(page, 200);
}

async function pinboardPullEnd(ctx: StepContext): Promise<void> {
  if (ctx.device === 'maus') await ctx.page.mouse.up();
  else if (heldTouch) {
    const held = heldTouch;
    heldTouch = undefined;
    await held.send('touchEnd');
  }
  await settle(ctx.page, 300);
  await ctx.page.keyboard.press('Control+z');
  await settle(ctx.page, 300);
}

/**
 * r14-gl6 (Auftrag runde14-1.1-grundlagen Paket GL6, N378): the stored camera of the demo pinboard (`null`: forgotten, the start
 * view comes back) and the page loaded again – as pinboardArrowRight, with a value as openCanvasAt writes it.
 */
async function pinboardCamera(ctx: StepContext, cam: { x: number; y: number; zoom: number } | null): Promise<void> {
  const { page } = ctx;
  await settle(page, 400);
  await page.evaluate(
    ({ key, value }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('settings', 'readwrite');
          if (value === null) tx.objectStore('settings').delete(key);
          else tx.objectStore('settings').put({ key, value });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { key: 'canvas.viewport.canvas-allgemein', value: cam ? JSON.stringify(cam) : null },
  );
  await page.reload();
  await page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(page, 900);
}

/** r14-gl6: a card's stored fixed height (`undefined`: by its content) behind the store's back, then the page loaded again. */
async function pinboardCardHeight(ctx: StepContext, id: string, height: number | undefined): Promise<void> {
  const { page } = ctx;
  await page.evaluate(
    ({ cid, h }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('canvas_cards', 'readwrite');
          const cards = tx.objectStore('canvas_cards');
          const get = cards.get(cid);
          get.onsuccess = () => {
            const row = { ...(get.result as Record<string, unknown>) };
            if (h === null) delete row.height;
            else row.height = h;
            cards.put(row);
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { cid: id, h: height ?? null },
  );
  await page.reload();
  await page.locator(`${SCENE} [data-canvascard]`).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(page, 900);
}

/**
 * r14-gl6 (N378, G-E15, G-E16): a note of the demo pinboard written in – chosen by a press near its left edge at half its height, a second press
 * there after the double-tap window writes (the toolbar floats above the card; since GL6 the bottom pill stays while writing).
 */
async function pinboardWriteNote(ctx: StepContext, text = 'Nicht vergessen'): Promise<void> {
  const { page } = ctx;
  const note = await pinboardCard(ctx, text);
  const b = (await note.boundingBox())!;
  // the middle of its height: at the touch the chosen card's bottom band reaches up to 22 px into it
  const at = { x: Math.min(40, b.width / 3), y: b.height / 2 };
  await press(ctx, note, at);
  await page.waitForTimeout(600);
  // the second press at the screen point: the chosen card's ring and controls lie over it (Playwright's hit check timed out at the
  // touch, the before sheet of GL6) – the press reaches the card through them as a finger's would
  const p = { x: b.x + at.x, y: b.y + at.y };
  if (touchInput(ctx)) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
  await page.locator(`${SCENE} [data-cardediting]`).waitFor({ state: 'visible', timeout: WAIT });
  await settle(page);
}

async function pinboardWriteEnd(ctx: StepContext): Promise<void> {
  await ctx.page.keyboard.press('Escape');
  await settle(ctx.page, 300);
}

/** The demo note „Ideen fürs Cover“ (seven lines) with a fixed height of 96: its text does not fit (PW-9). */
const COVER_NOTE = 'canvas-allgemein~doc~notiz-cover';

/** Z2 in the library: a document chosen – its editor beside the list. */
async function libraryDocument(ctx: StepContext): Promise<void> {
  await press(ctx, ctx.page.locator(`${SCENE} [data-library]`).getByText('Fotobuch', { exact: true }).first());
  await settle(ctx.page);
}

/**
 * r14-ma1 (E52; N283): one element chosen alone – its ring without the open title: the board's card (a click, with the mouse Esc
 * ends the title the click opened). The phone's tap opens the details' page, so there one element is chosen in „Mehrere auswählen“.
 */
async function chooseOne(ctx: StepContext): Promise<void> {
  if (ctx.device === 'handy') return chooseSeveral(ctx, 1);
  await chooseCard(ctx, boardCard(ctx.page, 'el-a+1b'));
  if (!(ctx.touch ?? ctx.device !== 'maus')) {
    await ctx.page.keyboard.press('Escape');
    await settle(ctx.page, 300);
  }
}

/**
 * r14-ma1 (E52): `count` elements chosen together – with the mouse by Strg-click, at the touch in the mode of the menu „Ansicht“ ›
 * „Mehrere auswählen“. The board takes two neighbours below each other and a routine's card, the phone the first ones in view.
 */
async function chooseSeveral(ctx: StepContext, count: number): Promise<void> {
  const { page } = ctx;
  const touch = ctx.touch ?? ctx.device !== 'maus';
  if (touch) {
    await viewMenuRow(ctx, 'Mehrere auswählen');
    await settle(page, 400);
  }
  const all = page.locator(`${SCENE} [role="button"]:has([data-cardtitle])`).filter({ visible: true });
  await all.first().waitFor({ state: 'visible', timeout: WAIT });
  const vp = page.viewportSize() ?? { width: 1440, height: 900 };
  const margin = Math.min(160, Math.round(vp.height * 0.18));
  const inView: { x: number; y: number; w: number; h: number; routine: boolean }[] = [];
  for (const c of await all.all()) {
    const b = await c.boundingBox();
    if (!b || b.x < 0 || b.x + b.width > vp.width || b.y < margin || b.y + b.height > vp.height - margin) continue;
    inView.push({ x: b.x, y: b.y, w: b.width, h: b.height, routine: ((await c.getAttribute('data-itemid')) ?? '').includes('~') });
  }
  const first = inView.find((b) => !b.routine) ?? inView[0];
  // its nearest neighbour below in the same column, then a routine's card (else the next one)
  const below = inView.filter((b) => b !== first && Math.abs(b.x - first.x) < 8 && b.y > first.y).sort((a, b) => a.y - b.y)[0];
  const chosen = [first, below, inView.find((b) => b.routine && b !== below)].filter((b) => b !== undefined);
  for (const b of inView) if (chosen.length < count && !chosen.includes(b)) chosen.push(b);
  for (const b of chosen.slice(0, count)) {
    const at = { x: b.x + Math.min(40, b.w / 3), y: b.y + Math.min(b.h / 2, 14) };
    if (touch) await page.touchscreen.tap(at.x, at.y);
    else {
      await page.keyboard.down('Control');
      await page.mouse.click(at.x, at.y);
      await page.keyboard.up('Control');
    }
    await settle(page, 200);
  }
  await settle(page, 400);
}

/** r14-ma1 (requirement 1a): the calendar's first chip of the tray chosen (below 1024 px and at the touch the drawer opens first). */
async function chooseTrayChip(ctx: StepContext): Promise<void> {
  const chip = ctx.page.locator(`${SCENE} [data-traychip]`).filter({ visible: true });
  const drawer = ctx.page.locator(`${SCENE} [data-caldrawer]`);
  if ((await drawer.count()) > 0 && (await ctx.page.locator(`${SCENE} [data-caldrawer="open"]`).count()) === 0) {
    await press(ctx, ctx.page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first());
    await ctx.page.locator(`${SCENE} [data-caldrawer="open"]`).waitFor({ state: 'visible', timeout: WAIT });
    await settle(ctx.page, 400);
  }
  await press(ctx, chip.nth(1), { x: 16, y: 8 });
  await settle(ctx.page);
  await discardTitle(ctx);
}

/** r14-ma1: Esc ends a title the click opened (the element stays chosen). */
async function discardTitle(ctx: StepContext): Promise<void> {
  if (!(await titleField(ctx.page).isVisible())) return;
  await ctx.page.keyboard.press('Escape');
  await settle(ctx.page, 300);
}

/** r14-kr3 (E58): hides or shows the first column in the calendar's menu „Ansicht“ and sets „Ausgeblendete Spalten zeigen“. */
async function hideFirstColumn(ctx: StepContext, show: 'An' | 'Aus'): Promise<void> {
  const { page } = ctx;
  await openViewMenu(ctx);
  await press(ctx, page.getByRole('menuitemcheckbox', { name: /^Spalte / }).first());
  await settle(page, 400);
  await closeMenu(ctx);
  await page.goto('/settings');
  await press(ctx, page.locator(`[aria-label="Ausgeblendete Spalten zeigen: ${show}"]`));
  await settle(page, 600);
  await page.goto('/calendar');
  await page.locator(READY.kalender).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(page, 900);
}

/** r14-kr3 (E58, Z4s): a column hidden and shown in the calendar all the same – then the menu „Ansicht“ open. */
async function menuWithHiddenColumn(ctx: StepContext): Promise<void> {
  await hideFirstColumn(ctx, 'An');
  await openViewMenu(ctx);
}

/** r14-kr3: the column shown again, the setting off (the context's next rows start as before). */
async function hiddenColumnBack(ctx: StepContext): Promise<void> {
  await closeMenu(ctx);
  await hideFirstColumn(ctx, 'Aus');
}

/** r14-kr3 (E60, Zseite): the phone's page of an element, opened by a tap on its card (it glides in). */
async function elementPage(ctx: StepContext): Promise<void> {
  await press(ctx, await heldCard(ctx), { x: 24, y: 10 });
  await ctx.page.locator('[data-panel="details"]').filter({ visible: true }).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page, 900);
}

const rest: Step = { key: 'Z1', title: 'Ruhe', run: async () => {} };

/** r14-ws: one moving week step of the Bildblatt state Zw – forward at the board's foot (the board scrolls along) or back in view. */
interface WeekStepCase {
  dir: 1 | -1;
  /** 'foot': the element fixed at the foot as after a step (the next week lies below); 'middle': its top at 55 % of the view. */
  place: 'foot' | 'middle';
}

/**
 * r14-ws (Auftrag runde14-1.0.2-teil-c Paket WS, E36; N266): the chosen element in the middle of a week step. The first
 * picture of a case places it (`first`; the very first chooses it), later ones bring the board back to that place (the step before
 * was taken back by `weekStepUndone`); each presses „Woche vor“ / „Woche zurück“ in the details and holds the page's frames `frames`
 * frames after the element's week changed – the glide runs on requestAnimationFrame, the picture shows that moment. Nachbesserung
 * (R14-WS-B3): so the three pictures of a case are three moments of the same step from the same place (2, 5 and 8 frames), not
 * three steps; a hold with a release in between would not do – the step's curve runs on the clock, it would end at the release.
 */
async function weekStepMidway(ctx: StepContext, id: string, frames: number, c: WeekStepCase, first: 'choose' | 'place' | false): Promise<void> {
  const { page } = ctx;
  if (first === 'choose') {
    await chooseCard(ctx, boardCard(page, id));
    if (await page.evaluate(() => document.activeElement?.tagName === 'TEXTAREA')) await page.keyboard.press('Escape');
  }
  // twice: rows that mount after the first scroll may move the element a little
  for (let i = 0; i < (first ? 2 : 1); i++) {
    await page.evaluate(
      ({ itemId, place }) => {
        const w = window as unknown as { __wsPlace?: number };
        const scene = document.querySelector('[data-tabscene="active"]')!;
        const scroll = [...scene.querySelectorAll<HTMLElement>('div')].find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10 && !!e.querySelector('[data-boardweek]'))!;
        if (place === null) {
          scroll.scrollTop = w.__wsPlace ?? scroll.scrollTop;
          return;
        }
        const el = scene.querySelector<HTMLElement>(`[data-itemid="${itemId}"][data-inline="1"]`)!;
        const r = el.getBoundingClientRect();
        const a = scroll.getBoundingClientRect();
        // at the foot: where a step before fixed it – 80 px above the view's foot, at the touch 12 px above the floating pair
        const fab = [...scene.querySelectorAll<HTMLElement>('[data-createfab="task"]')].find((e) => e.getBoundingClientRect().height > 0)?.getBoundingClientRect().top;
        const line = Math.min(a.top + scroll.clientHeight - 80, fab === undefined ? Infinity : fab - 12);
        scroll.scrollTop += place === 'foot' ? r.bottom - line : r.top - (a.top + scroll.clientHeight * 0.55);
        w.__wsPlace = scroll.scrollTop;
      },
      { itemId: id, place: first ? c.place : null },
    );
    await settle(page);
  }
  await page.evaluate(
    ({ itemId, after }) => {
      type Gate = { hold: boolean; held: FrameRequestCallback[]; raf: typeof requestAnimationFrame };
      const w = window as unknown as { __wsGate?: Gate };
      const raf = w.__wsGate?.raf ?? window.requestAnimationFrame.bind(window);
      const gate: Gate = { hold: false, held: [], raf };
      w.__wsGate = gate;
      window.requestAnimationFrame = (cb) => {
        if (gate.hold) {
          gate.held.push(cb);
          return 0;
        }
        return raf(cb);
      };
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const weekNow = () => scene.querySelector<HTMLElement>(`[data-itemid="${itemId}"][data-inline="1"]`)?.closest<HTMLElement>('[data-boardweek]')?.dataset.boardweek;
      const from = weekNow();
      let count = -1;
      const tick = () => {
        if (count < 0 && weekNow() !== from) count = 0;
        if (count >= 0) count += 1;
        if (count >= after) gate.hold = true;
        else raf(tick);
      };
      raf(tick);
    },
    { itemId: id, after: frames },
  );
  await press(ctx, page.locator('[data-panel="details"]').filter({ visible: true }).first().getByRole('button', { name: c.dir === 1 ? 'Woche vor' : 'Woche zurück', exact: true }));
  // polled by time: a poll by frames would wait on the held frames
  await page.waitForFunction(() => (window as unknown as { __wsGate?: { hold: boolean } }).__wsGate?.hold === true, null, { timeout: WAIT, polling: 50 });
}

/** r14-ws: after each picture the step runs to its end and is taken back – the element in its week again (the rows after this one share the demo data of the context). */
async function weekStepUndone(ctx: StepContext): Promise<void> {
  await releaseFrames(ctx);
  await ctx.page.keyboard.press('Control+z');
  await settle(ctx.page);
  // the toast of the undo (5 s) would stand in the next picture, which shows the step, not its undo
  await ctx.page.getByRole('alert').first().waitFor({ state: 'hidden', timeout: 7000 }).catch(() => undefined);
}

/** r14-ws: the frames held by weekStepMidway run on; the glide ends. */
async function releaseFrames(ctx: StepContext): Promise<void> {
  await ctx.page.evaluate(() => {
    const w = window as unknown as { __wsGate?: { hold: boolean; held: FrameRequestCallback[]; raf: typeof requestAnimationFrame } };
    const gate = w.__wsGate;
    if (!gate) return;
    gate.hold = false;
    window.requestAnimationFrame = gate.raf;
    for (const cb of gate.held.splice(0)) gate.raf(cb);
  });
  await settle(ctx.page, 400);
}

/**
 * r14-gp (Auftrag runde14-1.0.2-teil-c Paket GP, E35; N265): the mouse over an element – its corner dots show only then. The
 * picture is taken where the step left the pointer (keepPointer).
 */
async function hoverOver(ctx: StepContext, target: Locator): Promise<void> {
  await target.scrollIntoViewIfNeeded({ timeout: WAIT });
  await target.hover({ timeout: WAIT });
  await settle(ctx.page, 300);
}

/**
 * r14-sl1 (Auftrag runde14-1.0.2-teil-b Paket SL1, E17): the open panel's switch „Leiste breiter“ in its head – the wide stage (at
 * the compact class, 768–1023 px, the whole view). `after` sets the narrow stage again: the stage is stored per device and class,
 * the next rows of the context start narrow.
 */
async function panelWide(ctx: StepContext): Promise<void> {
  // 1.1-WN-GP1: at the compact class the switch is „Vollbild“ / „Vollbild beenden“
  await press(ctx, ctx.page.locator(SCENE).getByRole('button', { name: /^(Leiste breiter|Vollbild)$/ }).filter({ visible: true }).first());
  await ctx.page.locator(`${SCENE} [data-panelwidth="wide"]`).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page);
}
async function panelNarrowAgain(ctx: StepContext): Promise<void> {
  const fold = ctx.page.locator(SCENE).getByRole('button', { name: /^(Leiste schmaler|Vollbild beenden)$/ }).filter({ visible: true });
  if ((await fold.count()) > 0) await press(ctx, fold.first());
  await settle(ctx.page, 400);
}

/**
 * r14-sz (Auftrag runde14-1.0.2-teil-b Paket SZ, Abnahme (c), (h)): the open panel's edge (PanelEdge, `data-paneledge`). „Ziehen“
 * holds the mouse in the middle of a drag by `dx` px (the shield and the dashed snap point in the picture); `after` takes it back
 * with Esc. „Höchstbreite“: the edge focused, Ende – the most where the panel stands; `after` sets narrow again (Pos1).
 */
const panelEdge = (page: Page): Locator => page.locator(`${SCENE} [data-paneledge="details"]`).first();
function panelDrag(dx: (edge: 'left' | 'right') => number): (ctx: StepContext) => Promise<void> {
  return async (ctx) => {
    const { page } = ctx;
    const edge = panelEdge(page);
    await edge.waitFor({ state: 'attached', timeout: WAIT });
    const side = (await edge.getAttribute('data-paneledgeside')) === 'right' ? 'right' : 'left';
    const b = (await edge.boundingBox())!;
    const x = b.x + b.width / 2;
    const y = b.y + Math.min(b.height / 2, 420);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(x + (dx(side) * i) / 12, y);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    }
    await settle(page, 200);
  };
}
async function panelDragEnd(ctx: StepContext): Promise<void> {
  await ctx.page.keyboard.press('Escape');
  await ctx.page.mouse.up();
  await settle(ctx.page, 300);
}
async function panelMost(ctx: StepContext): Promise<void> {
  const edge = panelEdge(ctx.page);
  await edge.focus();
  await ctx.page.keyboard.press('End');
  await edge.evaluate((el) => (el as HTMLElement).blur());
  await settle(ctx.page);
}
async function panelLeast(ctx: StepContext): Promise<void> {
  const edge = panelEdge(ctx.page);
  if ((await edge.count()) === 0) return;
  await edge.focus();
  await ctx.page.keyboard.press('Home');
  await edge.evaluate((el) => (el as HTMLElement).blur());
  await settle(ctx.page, 400);
}
/** The board's drag: towards the Spaltenfuge with 4 columns beside at 1440 (276 px wider); the calendar's 150 px wider. */
const boardDrag = panelDrag((side) => (side === 'right' ? -276 : 276));
const calendarDrag = panelDrag((side) => (side === 'right' ? -150 : 150));
const MOUSE_ONLY = 'die Kante zieht nur die Maus (am Touch schaltet der Umschalter im Kopf die Stufe)';

/**
 * Z3 on the board: one step per kind (ids of the demo data set). At the touch (820) the details' overlay covers the third column on
 * – a covered card hands its edit to the details' title (P10-B1) – so the cards of „Familie & Freunde“ are mouse steps only. r14-ks
 * (E21: columns from 208 px, three of 242 px at 820): the overlay reaches 56 px into the second column („Sport“) now, the routine
 * „Laufen“ there hands its edit to the details too – a mouse step as well (Nachweis r14-ks, „Offen“).
 */
const BOARD_TITLES: readonly { key: string; title: string; id: string; routine?: boolean; devices?: readonly Device[] }[] = [
  { key: 'Z3a', title: 'Aufgabe „Konzept schreiben“', id: 'el-konzept' },
  { key: 'Z3b', title: 'Termin in zwei Zeilen „Angebot präsentieren“', id: 'el-a+1b' },
  { key: 'Z3c', title: 'Termin „Kino mit Tim“', id: 'el-kino', devices: ['maus'] },
  { key: 'Z3d', title: 'Termin mit Notiz „Kundentermin“', id: 'el-kundentermin' },
  { key: 'Z3e', title: 'Aufgabe mit Notiz „Geschenk für Lea“', id: 'el-geschenk', devices: ['maus'] },
  { key: 'Z3f', title: 'Routine „Laufen“', id: 'rt-laufen', routine: true, devices: ['maus'] },
];

/** The words typed into „Team-Runde“ for three lines (discarded with Esc after the step). */
export const THREE_LINES_TEXT = ' mit allen aus Vertrieb, Einkauf und Technik';

// ----------------------------------------------------------------------- Zv und Profil „Robin“ (Vorbereitung Lauf r27, V1162)
/**
 * Zv (GP-04): so many weeks before the current one stand at the board's
 * top. The board loads 52 weeks back (PAST_WEEKS_MIN) and grows its window when its top comes within 8 weeks of that edge
 * (WINDOW_EDGE_WEEKS, src/core/layout/weekWindow.ts) – 48 lies past it.
 */
export const PAST_WEEKS_SCROLLED = 48;
/**
 * Copies of PAST_WEEKS_MIN (the board's window before it grows) and WINDOW_EDGE_WEEKS (src/core/layout/weekWindow.ts): Node reads
 * this file without the app's modules. tests/unit/bildblattVergangenheit.test.ts holds them equal to the app's values and
 * PAST_WEEKS_SCROLLED past the load edge.
 */
export const PAST_WEEKS_LOADED = 52;
export const PAST_EDGE_WEEKS = 8;
/**
 * The default scope's widths of Zv and of the profile „Robin“ (GEMEINSAM „Gestaltung“, „Bildblatt“: Zv at 1440 and 1180t; the
 * rows R – Z1 and Z2 – at 2560, 1920, 1440 and 1180t in the board, calendar, day plan and pinboard).
 */
// r14-gl5 Sammelrunde (R14-GL5-G3): with the profile „Robin“, also at 2560 and in the narrow KW column (820t, the year on its own
// line, R14-GL5-G1)
const PAST_WIDTHS: readonly string[] = ['2560', '1440', '1180t', '820t'];
const ROBIN_WIDTHS: readonly string[] = ['2560', '1920', '1440', '1180t'];
const ROBIN_MISSING = 'die Zeilen R (Profil „Robin“, Z1 und Z2) nimmt das Bildblatt bei 2560, 1920, 1440 und 1180t (GEMEINSAM „Gestaltung“, „Bildblatt“), nicht am Handy';

/** The profile's ids (src/core/store/seedRobin.ts ROBIN_ITEM_ID, ROBIN_TASK_ID; written here once like FULL). */
export const ROBIN = { item: 'robin-termin', task: 'robin-aufgabe' } as const;

/**
 * The demo server's marker switched off for a context (scripts/serve-werbung.mjs writes it into every index.html): the global stays
 * undefined, so the app starts like the plain test build and keeps a loaded profile – with the marker it loads the demo data again
 * on every load after loadSeed, which clears the demo's stored name (demoPlan).
 */
export async function noDemoMarker(target: Page | BrowserContext): Promise<void> {
  await target.addInitScript(() => {
    Object.defineProperty(globalThis, '__APP_WERBUNG__', { configurable: false, get: () => undefined, set: () => {} });
  });
}

/** Loads the profile „robin“ into the page's browser data (the next loads of the context keep it; without the demo marker). */
export async function loadRobinProfile(page: Page): Promise<void> {
  await page.goto('/?seed=robin');
  await page.getByText('Testdaten geladen (seed=robin)').first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(page, 300);
}

/** The ISO week `n` weeks before `week` ('YYYY-Www'): its Monday `n` × 7 days back, then that Monday's ISO week. */
export function weekBefore(week: string, n: number): string {
  const day = 86_400_000;
  const mondayOfWeek1 = (year: number) => {
    const jan4 = Date.UTC(year, 0, 4);
    return jan4 - ((new Date(jan4).getUTCDay() + 6) % 7) * day;
  };
  const [year, w] = week.split('-W').map(Number);
  const monday = mondayOfWeek1(year) + ((w - 1) * 7 - n * 7) * day;
  // the ISO year is the year of the week's Thursday
  const isoYear = new Date(monday + 3 * day).getUTCFullYear();
  const no = 1 + Math.floor((monday - mondayOfWeek1(isoYear)) / (7 * day));
  return `${isoYear}-W${String(no).padStart(2, '0')}`;
}

/**
 * r14-gl5 Sammelrunde (R14-GL5-G3, R14-VB-1): the week Zv scrolls to from `current` – KW 40 of the year before (beyond the ISO
 * year's turn: the board's KW cells and the calendar head name its year, GPV6), or PAST_WEEKS_SCROLLED weeks back where that lies
 * further (early in a year KW 40 of the year before is within the load edge). So it always lies past both, the same week at every
 * width and on every day of a week (before: always 48 weeks back – in December still in the current year, 2026-W02).
 */
export function pastTarget(current: string): string {
  const back = weekBefore(current, PAST_WEEKS_SCROLLED);
  const kw40 = `${Number(current.slice(0, 4)) - 1}-W40`;
  return kw40 < back ? kw40 : back;
}

/** How many weeks `week` lies before `current` (both 'YYYY-Www', `week` not after `current`; at most 200). */
export function weeksBack(current: string, week: string): number {
  for (let n = 0; n <= 200; n++) if (weekBefore(current, n) === week) return n;
  throw new Error(`${week} liegt nicht bis zu 200 Wochen vor ${current}`);
}

/**
 * Zv: the board scrolled up with the wheel, page by page like a user, until the target week (pastTarget) stands at the top, flush
 * under the column heads – past the load edge, so the window grows by a block above. The board mounts only the rows near the view,
 * so the proof is the room above the target row: without growth PAST_WEEKS_LOADED − its weeks back rows, grown a block more.
 * Throws when it did not grow: then the picture would not show the state.
 */
async function toPast(ctx: StepContext): Promise<void> {
  const { page } = ctx;
  const vh = page.viewportSize()?.height ?? 800;
  const vw = page.viewportSize()?.width ?? 1200;
  const current = await page.evaluate((scene) => document.querySelector(`${scene} [data-focustarget="kwcurrent"]`)?.closest('[data-boardweek]')?.getAttribute('data-boardweek') ?? '', SCENE);
  if (!current) throw new Error('Zv: die aktuelle Woche steht nicht im Board');
  const target = pastTarget(current);
  const back = weeksBack(current, target);
  // the room above the target row (the board's scroll offset) and the row's height
  const above = () =>
    page.evaluate(
      ({ scene, week }) => {
        const row = document.querySelector(`${scene} [data-boardweek="${week}"]`);
        if (!row) return null;
        let box = row.parentElement;
        while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
        return { offset: (box ?? document.scrollingElement)?.scrollTop ?? 0, rowH: row.getBoundingClientRect().height };
      },
      { scene: SCENE, week: target },
    );
  // grown: more room above than the rows up to the edge and the edge's own weeks (PAST_EDGE_WEEKS) would take
  const grown = (a: { offset: number; rowH: number } | null) => !!a && a.offset > Math.max(0, PAST_WEEKS_LOADED - back + PAST_EDGE_WEEKS) * a.rowH;
  const row = page.locator(`${SCENE} [data-boardweek="${target}"]`).first();
  // the column heads' bottom edge: the target row stands flush under it (the same week on top at every width, R14-VB-1)
  const heads = async () => {
    const b = await page.locator(`${SCENE} [data-colhead]`).first().boundingBox().catch(() => null);
    return b ? b.y + b.height : 40;
  };
  await page.mouse.move(Math.round(vw * 0.6), Math.round(vh * 0.6));
  let last: number | null = null;
  for (let i = 0; i < 120; i++) {
    const top = (await row.count()) > 0 ? ((await row.boundingBox())?.y ?? null) : null;
    const edge = await heads();
    if (top !== null && Math.abs(top - edge) <= 1) break;
    // the wheel moves no further (the board's top, the snap): near enough
    if (top !== null && last !== null && Math.abs(top - last) < 0.5 && Math.abs(top - edge) <= 12) break;
    last = top;
    // page by page (at most 90 % of the view per step), the last steps by the rest
    const want = top === null ? -vh * 0.8 : top - edge;
    await page.mouse.wheel(0, Math.round(Math.max(-vh * 0.9, Math.min(vh * 0.9, want))));
    await settle(page, 150);
  }
  // the window grows a moment after the top crossed the edge
  for (let i = 0; i < 20 && !grown(await above()); i++) await settle(page, 250);
  const a = await above();
  if (!grown(a)) throw new Error(`Zv: das Fenster ist nicht über den Laderand gewachsen (Ziel ${target}, Bildlauf ${Math.round(a?.offset ?? -1)} px über der Zeile, Zeile ${Math.round(a?.rowH ?? -1)} px)`);
  // the wheel's pointer leaves the cell (its hint „Aufgabe | Termin“ would stay in the picture)
  await parkPointer(page);
  await settle(page, 600);
}

/**
 * Zv in the calendar (GP-11): the board in the past, then its tab „Kalender“ – the calendar where the board stood. The row runs in a
 * context of its own (ownContext), so the calendar shows its default mode, not one an earlier row of the context chose.
 */
async function pastToCalendar(ctx: StepContext): Promise<void> {
  await toPast(ctx);
  await press(ctx, topBar(ctx.page).getByRole('tab', { name: 'Kalender', exact: true }));
  await ctx.page.locator('[data-tabscene="active"][data-view="calendar"]').waitFor({ state: 'attached', timeout: WAIT });
  await settle(ctx.page, 900);
}

/** The profile „Robin“ in the day plan: today's appointment chosen by the address, its details beside the day. */
async function robinDayPlanDetails(ctx: StepContext): Promise<void> {
  await ctx.page.goto(`/tagesplan?item=${ROBIN.item}`);
  await dayPlanDetails(ctx);
}

/**
 * r14-tp3: the day plan of the day `shift` days from today (`weekday`: that weekday of today's week instead, `weeks` weeks on),
 * loaded by ?tag=.
 */
async function dayPlanOn(ctx: StepContext, pick: { shift?: number; weekday?: number; weeks?: number }): Promise<void> {
  const day = await ctx.page.evaluate(({ shift, weekday, weeks }) => {
    const d = new Date();
    if (weekday !== undefined) d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + weekday + 7 * (weeks ?? 0));
    else d.setDate(d.getDate() + (shift ?? 0));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, pick);
  await ctx.page.goto(`/tagesplan?tag=${day}`);
  await ctx.page.locator(READY.tagesplan).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(ctx.page, 900);
}

/** The clocks a step anchored (tests/web/fixtures.ts fixClock's way: only Date, timers stay real), taken back by the step's `after`. */
const anchoredClocks = new WeakMap<Page, { dispose(): Promise<void> }>();

/** r14-tp3 („Tagesplan Abend“ with a fixed clock): today at 20:30 – the day's earlier rows past, the now line in the evening. */
async function dayPlanEvening(ctx: StepContext): Promise<void> {
  const at = await ctx.page.evaluate(() => {
    const d = new Date();
    d.setHours(20, 30, 0, 0);
    return d.getTime();
  });
  const script = await ctx.page.addInitScript((anchor: number) => {
    const Prior = Date;
    const offset = anchor - Prior.now();
    function Anchored(this: unknown, ...args: unknown[]): unknown {
      if (!new.target) return new Prior(Prior.now() + offset).toString();
      if (args.length === 0) return new Prior(Prior.now() + offset);
      return new (Prior as unknown as new (...a: unknown[]) => Date)(...args);
    }
    Anchored.prototype = Prior.prototype;
    Anchored.now = () => Prior.now() + offset;
    Anchored.parse = Prior.parse;
    Anchored.UTC = Prior.UTC;
    (globalThis as unknown as { Date: unknown }).Date = Anchored;
  }, at);
  anchoredClocks.set(ctx.page, script);
  await ctx.page.reload();
  await ctx.page.locator(READY.tagesplan).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(ctx.page, 900);
}

/** Nachbesserung r14-tp3 (R14-TP3-B1): the cards of the day plan's Z3 (the demo data's Thursday): one line each, a task in a range. */
const DAY_TITLES: readonly { key: string; title: string; id: string }[] = [
  { key: 'Z3a', title: 'Aufgabe mit Uhrzeit „Angebot vorbereiten“', id: 'el-angebot' },
  { key: 'Z3b', title: 'Termin „Zahnarzt“', id: 'el-zahnarzt' },
  { key: 'Z3c', title: 'Aufgabe im Bereich „Krafttraining“ (ohne Uhrzeit)', id: 'el-kraft' },
];

/** A card of the day plan by its element's id. */
function dayPlanCard(page: Page, id: string): Locator {
  return page.locator(`${SCENE} [data-dayplan="live"] [data-itemid="${id}"]`).first();
}

/** The day plan's page scrolls (its tallest scroll box under `body`). */
function dayPlanScroll(ctx: StepContext): Locator {
  return ctx.page.locator('body');
}

async function releaseClock(ctx: StepContext): Promise<void> {
  await anchoredClocks.get(ctx.page)?.dispose();
  anchoredClocks.delete(ctx.page);
}

export const STATES: readonly StateRow[] = [
  // ------------------------------------------------------------------------------------------------ Tagesplan (r14-tp2; vorher r13-gk3, SPEZ §5)
  // r14-tp2 (Auftrag runde14-1.1-tagesplan Paket TP2 requirement 7 (d)): the head of today; the details beside the day on the right
  // (its default) and on the left; the menu „Ansicht“; an empty day. Überholt: Z1 „leere Seite mit Plakette“ (r13-gk3).
  { view: 'tagesplan', state: 'Z1', title: 'Ruhe (Kopf des heutigen Tages)', path: '/tagesplan', devices: ALL, steps: [rest] },
  {
    view: 'tagesplan',
    state: 'Z2',
    title: 'Element gewählt, Details rechts neben dem Tag',
    path: '/tagesplan?item=el-team-runde',
    devices: WIDE,
    missing: 'am Handy öffnet ein Element die Details als eigene Seite (Zustand „element“)',
    steps: [{ key: 'Z2', title: '„Team-Runde“ gewählt, Details rechts', run: dayPlanDetails }],
  },
  {
    view: 'tagesplan',
    state: 'Z2b',
    title: 'Element gewählt, Details links neben dem Tag',
    path: '/tagesplan?item=el-team-runde',
    devices: WIDE,
    missing: 'am Handy öffnet ein Element die Details als eigene Seite (Zustand „element“)',
    panelSide: { dayplan: 'left' },
    steps: [{ key: 'Z2b', title: '„Team-Runde“ gewählt, Details links', run: dayPlanDetails }],
  },
  {
    view: 'tagesplan',
    state: 'Z4',
    title: 'Menü „Ansicht“ offen',
    path: '/tagesplan',
    devices: ALL,
    steps: [{ key: 'Z4', title: 'Menü „Ansicht“', run: (ctx) => openViewMenu(ctx) }],
  },
  {
    view: 'tagesplan',
    state: 'Z6',
    title: 'Leerer Tag (nichts geplant)',
    // Nachbesserung r14-tp3 (R14-TP3-B3): the Sunday 26 weeks on – past the demo data's last week (it moves with today, so a fixed
    // date such as 2027-03-07 came to hold appointments), and its routines (Mo, Mi, Fr; Sa) leave a Sunday empty
    path: '/tagesplan',
    devices: ALL,
    sheetOnly: true,
    steps: [{ key: 'Z6', title: 'ein Tag ohne Elemente', run: (ctx) => dayPlanOn(ctx, { weekday: 6, weeks: 26 }) }],
  },
  // Nachbesserung r14-tp3 (R14-TP3-B1, GEMEINSAM „Gestaltung“ Z3): writing in the title of the day plan's card per kind, on the
  // Thursday of the demo week (Details right, beside the day from 768 px). A routine day has no field in its card (its tap opens
  // its week element's details), so no step of its own; three lines typed into the two-hour appointment
  {
    view: 'tagesplan',
    state: 'Z3',
    title: 'Schreiben im Titel des Kasterls je Art (Details rechts)',
    path: '/tagesplan',
    devices: WIDE,
    widths: ['1440', '820t'],
    missing: 'am Handy öffnet ein Tipp die Seite des Elements (kein Titelfeld im Kasterl)',
    panelSide: { dayplan: 'right' },
    steps: [
      ...DAY_TITLES.map((t): Step => ({ key: t.key, title: t.title, run: (ctx) => dayPlanOn(ctx, { weekday: 3 }).then(() => writeIn(ctx, dayPlanCard(ctx.page, t.id))), after: discard })),
      {
        key: 'Z3d',
        title: 'Termin „Kino mit Tim“ in drei Zeilen (getippt)',
        run: async (ctx) => {
          await dayPlanOn(ctx, { weekday: 3 });
          await writeIn(ctx, dayPlanCard(ctx.page, 'el-kino'));
          await ctx.page.keyboard.type(THREE_LINES_TEXT);
          await settle(ctx.page, 500);
        },
        after: discard,
      },
    ],
  },
  // r14-tp3 (Auftrag runde14-1.1-tagesplan Paket TP3, Zustandszeilen): the timeline at rest on a full day (the demo data's Thursday:
  // appointments, a task in a range, one past a range's end), in the evening with a fixed clock (today 20:30) and on a past day
  // (yesterday) – rest states like Z1, so in every required width dark and at 1440 and 390 light
  {
    view: 'tagesplan',
    state: 'Z1voll',
    title: 'Tagesplan voll (Donnerstag der Woche, ganz gescrollt)',
    path: '/tagesplan',
    devices: ALL,
    steps: [{ key: 'Z1voll', title: 'Donnerstag der Woche', run: (ctx) => dayPlanOn(ctx, { weekday: 3 }), scroll: dayPlanScroll }],
  },
  {
    view: 'tagesplan',
    state: 'Z1abend',
    title: 'Tagesplan Abend (feste Uhr 20:30)',
    path: '/tagesplan',
    devices: ALL,
    steps: [{ key: 'Z1abend', title: 'heute um 20:30', run: dayPlanEvening, after: releaseClock, scroll: dayPlanScroll }],
  },
  {
    view: 'tagesplan',
    state: 'Z1gestern',
    title: 'Tagesplan vergangener Tag (gestern)',
    path: '/tagesplan',
    devices: ALL,
    steps: [{ key: 'Z1gestern', title: 'gestern, gedimmt', run: (ctx) => dayPlanOn(ctx, { shift: -1 }), scroll: dayPlanScroll }],
  },
  // ------------------------------------------------------------------------------------------------ Fotos (r14-ph, ME20)
  { view: 'fotos', state: 'Z1', title: 'Ruhe (Seite „kommt später“ mit Plakette)', path: '/fotos', devices: ALL, steps: [rest] },
  // ------------------------------------------------------------------------------------------------ Wochenboard
  { view: 'wochenboard', state: 'Z1', title: 'Ruhe', path: '/', devices: ALL, steps: [rest] },
  // r14-gp (E35): the corner dots show with the mouse only while it is over an element
  {
    view: 'wochenboard',
    state: 'Zh',
    title: 'Maus über einem Kasterl',
    path: '/',
    devices: ['maus'],
    missing: 'am Touch gibt es kein Darüberfahren (die Punkte stehen dort in Ruhe)',
    steps: [{ key: 'Zh', title: 'Maus über „Angebot präsentieren“', run: (ctx) => hoverOver(ctx, boardCard(ctx.page, 'el-a+1b')), keepPointer: true }],
  },
  {
    view: 'wochenboard',
    state: 'Z2',
    title: 'Kasterl gewählt, Details links (Titel offen)',
    path: '/',
    devices: WIDE,
    missing: 'am Handy öffnet ein Kasterl die Details als eigene Seite (Zustand „element“)',
    steps: [{ key: 'Z2', title: '„Angebot präsentieren“ gewählt', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-a+1b')) }],
  },
  {
    view: 'wochenboard',
    state: 'Z2b',
    title: 'Kasterl gewählt, Details rechts (Titel offen)',
    path: '/',
    devices: WIDE,
    missing: 'am Handy öffnet ein Kasterl die Details als eigene Seite (Zustand „element“)',
    panelSide: { board: 'right' },
    steps: [{ key: 'Z2b', title: '„Team-Runde“ gewählt, Details rechts', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-team-runde')) }],
  },
  // r14-dz (E45, E46; N268, N283): the details from „Zeit“ to their end – an appointment with a clock time (1440, 820t), a
  // routine (1440) and the duration's choice open (1440); the phone's rows are the item page's (view „element“, Z2d)
  {
    view: 'wochenboard',
    state: 'Z2d',
    title: 'Details ab „Zeit“: Termin mit Uhrzeit ans Ende gerollt, Routine, Auswahl der Dauer offen',
    path: '/',
    devices: WIDE,
    missing: 'am Handy sind die Details eine eigene Seite (Zustand „element“ Z2d)',
    steps: [
      { key: 'Z2d1', title: '„Angebot präsentieren“ (10:00–11:00), Details ans Ende gerollt', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-a+1b')).then(() => detailsToEnd(ctx)) },
      { key: 'Z2d2', title: 'Routine „Laufen“, Details bei „Wiederholen“', devices: ['maus'], run: (ctx) => chooseCard(ctx, routineCard(ctx.page, 'rt-laufen')).then(() => detailsToRepeat(ctx)) },
      { key: 'Z2d3', title: '„Angebot präsentieren“, Auswahl der Dauer offen', devices: ['maus'], run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-a+1b')).then(() => durationChoiceOpen(ctx)), after: closeMenu },
    ],
  },
  // r14-nf (E66): „+ Datum“ in the row of a routine's two exceptions (`npm run bildblatt -- --zustaende Zausn`)
  {
    view: 'wochenboard',
    state: 'Zausn',
    title: 'Details: Routine mit zwei Ausnahmen',
    path: '/',
    devices: ALL,
    steps: [{ key: 'Zausn', title: 'Routine „Laufen“, „Ausnahmen“ im Bild (am Handy ihre Seite)', run: routineExceptions }],
  },
  // r14-ws (E36, N266): the element in the middle of a week step – three moments of the same step (after 2, 5 and 8 frames)
  // forward at the board's foot with the scroll (Zw1–Zw3) and back into the current week in view, its target in „Heute“, gliding
  // over that cell's elements (Zw4–Zw6; Nachbesserung R14-WS-B3, R14-WS-G1), at 1440 and 820t
  // (`npm run bildblatt -- --zustaende Zw --breiten 1440,820t wochenboard`)
  {
    view: 'wochenboard',
    state: 'Zw',
    title: 'Element mitten im Wochenwechsel (am unteren Rand, zurück im Bild)',
    path: '/',
    devices: WIDE,
    missing: 'am Handy hat das Element eine eigene Seite, die Bewegung entfällt (E36 7)',
    // a moment of a motion, held: nothing for the guard (it checks the board at rest and in its states)
    sheetOnly: true,
    steps: ([{ dir: 1, place: 'foot' }, { dir: -1, place: 'middle' }] as const).flatMap((c, k) =>
      [2, 5, 8].map((frames, i) => ({
        key: `Zw${k * 3 + i + 1}`,
        title: `„Angebot präsentieren“, ${c.dir === 1 ? 'Woche vor am unteren Rand' : 'Woche zurück im Bild'}, nach ${frames} Frames`,
        run: (ctx: StepContext) => weekStepMidway(ctx, 'el-a+1b', frames, c, i > 0 ? false : k === 0 ? 'choose' : 'place'),
        after: weekStepUndone,
      })),
    ),
  },
  // r14-sl1 (E17, E19): the panel's wide stage beside the board (768–1023 px: the whole view), on both sides
  {
    view: 'wochenboard',
    state: 'Z2 breit',
    title: 'Kasterl gewählt, Details links, Stufe breit',
    path: '/',
    devices: WIDE,
    missing: 'am Handy öffnet ein Kasterl die Details als eigene Seite (Zustand „element“)',
    steps: [{ key: 'Z2breit', title: '„Angebot präsentieren“, Leiste breit', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-a+1b')).then(() => panelWide(ctx)), after: panelNarrowAgain }],
  },
  {
    view: 'wochenboard',
    state: 'Z2b breit',
    title: 'Kasterl gewählt, Details rechts, Stufe breit',
    path: '/',
    devices: WIDE,
    missing: 'am Handy öffnet ein Kasterl die Details als eigene Seite (Zustand „element“)',
    panelSide: { board: 'right' },
    steps: [{ key: 'Z2bbreit', title: '„Team-Runde“, Details rechts, Leiste breit', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-team-runde')).then(() => panelWide(ctx)), after: panelNarrowAgain }],
  },
  // r14-sz (Abnahme (c), (h)): the edge in the middle of a drag (shield), the panel at the most where it stands – each side its row
  {
    view: 'wochenboard',
    state: 'Ziehen',
    title: 'Kante ziehen (Maus gehalten), Details links',
    path: '/',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    steps: [{ key: 'Zziehen', title: '„Angebot präsentieren“, Kante gezogen', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-a+1b')).then(() => boardDrag(ctx)), after: panelDragEnd, keepPointer: true }],
  },
  {
    view: 'wochenboard',
    state: 'Ziehen b',
    title: 'Kante ziehen (Maus gehalten), Details rechts',
    path: '/',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    panelSide: { board: 'right' },
    steps: [{ key: 'Zbziehen', title: '„Team-Runde“, Details rechts, Kante gezogen', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-team-runde')).then(() => boardDrag(ctx)), after: panelDragEnd, keepPointer: true }],
  },
  {
    view: 'wochenboard',
    state: 'Z2 Höchstbreite',
    title: 'Kasterl gewählt, Details links, Höchstbreite (Ende an der Kante)',
    path: '/',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    steps: [{ key: 'Z2max', title: '„Angebot präsentieren“, Leiste auf Höchstbreite', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-a+1b')).then(() => panelMost(ctx)), after: panelLeast }],
  },
  {
    view: 'wochenboard',
    state: 'Z2b Höchstbreite',
    title: 'Kasterl gewählt, Details rechts, Höchstbreite (Ende an der Kante)',
    path: '/',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    panelSide: { board: 'right' },
    steps: [{ key: 'Z2bmax', title: '„Team-Runde“, Details rechts, Leiste auf Höchstbreite', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, 'el-team-runde')).then(() => panelMost(ctx)), after: panelLeast }],
  },
  {
    view: 'wochenboard',
    state: 'Z3',
    title: 'Schreiben im Titel je Art (Details rechts, das Kasterl bleibt frei)',
    path: '/',
    devices: WIDE,
    missing: 'am Handy hat das Kasterl kein Titelfeld (Titel in den Details)',
    panelSide: { board: 'right' },
    steps: [
      ...BOARD_TITLES.map(
        (t): Step => ({ key: t.key, title: t.title, devices: t.devices, run: (ctx) => writeIn(ctx, t.routine ? routineCard(ctx.page, t.id) : boardCard(ctx.page, t.id)), after: discard }),
      ),
      {
        key: 'Z3g',
        title: 'Termin in drei Zeilen (getippt)',
        run: async (ctx) => {
          await writeIn(ctx, boardCard(ctx.page, 'el-team-runde'));
          await ctx.page.keyboard.type(THREE_LINES_TEXT);
          await settle(ctx.page, 500);
        },
        after: discard,
      },
    ],
  },
  {
    // r13-gk3: the menu „Ansicht“ in every width (SPEZ N187 §3)
    view: 'wochenboard',
    state: 'Z4',
    title: 'Menü „Ansicht“ offen',
    path: '/',
    devices: ALL,
    steps: [{ key: 'Z4', title: 'Menü „Ansicht“', run: (ctx) => openViewMenu(ctx) }],
  },
  {
    // r13-gk3 (SPEZ N187 §2.6, §10): the phone changes the view through its switcher
    view: 'wochenboard',
    state: 'Z4u',
    title: 'Umschalter der Ansichten offen (Handy)',
    path: '/',
    devices: ['handy'],
    missing: 'ab 768 px stehen die Ansichten als Reiter in der Leiste',
    steps: [{ key: 'Z4u', title: 'Umschalter offen', run: (ctx) => openViewMenu(ctx, /^Ansicht wechseln/) }],
  },
  // r14-hw (Auftrag runde14-1.0.2-teil-d Paket HW, E38; N215-7, N273): the strips of the neighbour weeks only while dragging
  {
    view: 'wochenboard',
    state: 'Zrand',
    title: 'Handy: Element gehoben am rechten Rand',
    path: '/',
    devices: ['handy'],
    missing: 'am iPad und mit der Maus hat das Wochenboard keine Wochenstreifen (E38)',
    // r14-pr2: the finger holds and pulls – 600 (the phone's layout with a mouse) has no finger
    touchOnly: true,
    steps: [{ key: 'Zrand', title: 'Kasterl gehalten und an den rechten Rand gezogen', run: liftToRightEdge, after: heldDragEnd }],
  },
  // r14-ma1 (E52; N283): the sign of the choice – one element with its ring, three with the ring and the strong left edge
  // (`npm run bildblatt -- --zustaende Zein,Zdrei`)
  {
    view: 'wochenboard',
    state: 'Zein',
    title: 'Ein Element gewählt',
    path: '/',
    devices: ALL,
    steps: [{ key: 'Zein', title: 'ein Element gewählt (am Handy in „Mehrere auswählen“)', run: chooseOne }],
  },
  {
    view: 'wochenboard',
    state: 'Zdrei',
    title: 'Drei Elemente ausgewählt',
    path: '/',
    devices: ALL,
    steps: [{ key: 'Zdrei', title: 'drei Elemente ausgewählt, Leiste unten', run: (ctx) => chooseSeveral(ctx, 3) }],
  },
  // r14-hw (E43; SA-N2): the week picker – at the phone the week title in the head, from 768 px the corner „WOCHE“
  {
    view: 'wochenboard',
    state: 'Zwahl',
    title: 'Wochenwahl offen',
    path: '/',
    devices: ALL,
    steps: [{ key: 'Zwahl', title: '„Woche wählen“ offen', run: openWeekPicker, after: closeMenu }],
  },
  // r14-mt (Auftrag runde14-1.0.2-teil-c Paket MT, E26, E24): held until it lifts and let go without a move – the card's menu beside it
  {
    view: 'wochenboard',
    state: 'Z4h',
    title: 'Menü nach Halten offen (Touch)',
    path: '/',
    devices: ['touch', 'handy'],
    missing: HOLD_MISSING,
    touchOnly: true,
    steps: [{ key: 'Z4h', title: 'Kasterl gehalten und losgelassen', run: async (ctx) => holdMenu(ctx, await heldCard(ctx)), after: closeMenu }],
  },
  // r14-mw (Auftrag runde14-1.0.2-teil-c Paket MW, E25): the sheet „Verschieben nach“ of a card (right click, at the touch held)
  {
    view: 'wochenboard',
    state: 'Z4v',
    title: 'Blatt „Verschieben nach“ offen',
    path: '/',
    devices: ALL,
    steps: [{ key: 'Z4v', title: 'Blatt „Verschieben nach“ eines Kasterls', run: async (ctx) => moveSheet(ctx, await heldCard(ctx)), after: closeMenu }],
  },
  // r14-al1 (E47 to E49; N283, N214, N215-8): a chosen free area with „Aufgabe“ and „Termin“ (1440, 820t), the sheet „Neu“ of
  // the one „+“ (820t, 390), an empty section at the phone (390) – `npm run bildblatt -- --zustaende Zfl,Zneu,Zleer`
  {
    view: 'wochenboard',
    state: 'Zfl',
    title: 'Fläche gewählt',
    path: '/',
    devices: WIDE,
    missing: 'am Handy wählt ein Tipp keine Fläche (E49: angelegt wird über das „+“)',
    steps: [{ key: 'Zfl', title: 'freie Fläche einer Zelle gewählt', run: chooseFreeArea, after: closeMenu }],
  },
  {
    view: 'wochenboard',
    state: 'Zneu',
    title: 'Blatt „Neu“ offen',
    path: '/',
    devices: ['touch', 'handy'],
    missing: 'mit der Maus gibt es kein „+“ (wie heute, E48)',
    steps: [{ key: 'Zneu', title: '„+“ gedrückt, Blatt „Neu“', run: openNewSheet, after: closeMenu }],
  },
  {
    view: 'wochenboard',
    state: 'Zleer',
    title: 'Handy: leerer Abschnitt',
    path: '/',
    devices: ['handy'],
    missing: 'nur am Handy hat ein leerer Abschnitt eine eigene Fläche',
    steps: [{ key: 'Zleer', title: 'leerer Abschnitt in Sicht', run: emptySection }],
  },
  // r14-bg (Auftrag runde14-1.0.2-teil-c Paket BG, E31): the shortcuts dialog from the account menu, its words as evidence – the
  // default scope takes it at 1440 dark, the picture sheet pages through its scroll area (`npm run bildblatt -- --zustaende Ztasten`)
  {
    view: 'wochenboard',
    state: 'Ztasten',
    title: 'Tastenkürzel-Dialog',
    path: '/',
    devices: ['maus'],
    missing: 'Tastenkürzel gibt es nur mit Maus und Tastatur',
    sheetOnly: true,
    steps: [
      {
        key: 'Ztasten',
        title: 'Tastenkürzel (Konto-Menü)',
        run: async (ctx) => {
          await press(ctx, ctx.page.getByRole('button', { name: /^Konto und Einstellungen/ }).filter({ visible: true }).first());
          await press(ctx, ctx.page.getByRole('menuitem', { name: 'Tastenkürzel', exact: true }));
          await ctx.page.getByRole('dialog', { name: 'Tastenkürzel' }).waitFor({ state: 'visible', timeout: WAIT });
          await settle(ctx.page);
        },
        after: discard,
        scroll: (ctx) => ctx.page.getByRole('dialog', { name: 'Tastenkürzel' }).locator('[data-scrollarea]').first(),
      },
    ],
  },
  {
    view: 'wochenboard',
    state: 'Z5',
    title: 'Modus „Spalten bearbeiten“ mit „Fertig“',
    path: '/',
    devices: WIDE,
    missing: 'das Handy-Board hat keine Spaltenköpfe zum Bearbeiten',
    steps: [
      {
        key: 'Z5',
        title: 'Spalten bearbeiten',
        run: async (ctx) => {
          // r13-gk3 (SPEZ N187 §3.3, R5-E3): a row of the menu „Ansicht“; „Fertig“ stands then 12 px before Rückgängig
          await viewMenuRow(ctx, 'Spalten bearbeiten');
          await ctx.page.locator(`${SCENE} input[aria-label^="Spaltenname "]`).first().waitFor({ state: 'visible', timeout: WAIT });
          await settle(ctx.page);
        },
      },
    ],
  },
  // r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E32, E33; N257): the details of „Kino mit Tim“ (its column „Familie &
  // Freunde“ has no categories) – the field of a new category open with a typed name (Zk, at 1440, 820t and 390), and the window
  // „Kategorien · Familie & Freunde“ (Zkf, at 1440 and 390: the phone's sheet); on the phone the item's page
  // (`npm run bildblatt -- --zustaende Zk,Zkr,Zkf --breiten 1440,820t,390 wochenboard`). Sammelrunde 1.1-M (R14-KG1-B1): with the
  // details of KG1 (Form E: „+“ named „Neue Kategorie“, the field beside it or in a row of its own – Zkr), Zkf from the menu at the
  // column's head
  {
    view: 'wochenboard',
    state: 'Zk',
    title: 'Neue Kategorie in den Details („Kino mit Tim“, Spalte ohne Kategorien; am Handy die Seite des Elements)',
    path: '/',
    devices: ALL,
    sheetOnly: true,
    steps: [{ key: 'Zk', title: 'Feld neben dem „+“ offen, „Konzerte“ getippt', run: newLabelField, after: discard }],
  },
  {
    view: 'wochenboard',
    state: 'Zkr',
    title: 'Neue Kategorie in eigener Reihe („Lieblingsfotos wählen“: Stufe, „Fotobuch“, „Skiurlaub“; am Handy die Seite des Elements)',
    path: '/',
    devices: ALL,
    sheetOnly: true,
    steps: [{ key: 'Zkr', title: 'Feld unter den Knöpfen offen, „Konzerte“ getippt', run: newLabelFieldRow, after: discard }],
  },
  {
    view: 'wochenboard',
    state: 'Zkf',
    title: 'Kategorien der Spalte aus dem Menü am Spaltenkopf (unter dem Kopf; am Handy das Blatt der ersten Spalte „Arbeit“)',
    path: '/',
    devices: ALL,
    sheetOnly: true,
    steps: [{ key: 'Zkf', title: 'Fenster „Kategorien · Familie & Freunde“ (am Handy „· Arbeit“) aus dem Menü am Spaltenkopf', run: columnLabelsWindow, after: discard }],
  },
  // ------------------------------------------------------------------------------------------------ Kalender
  { view: 'kalender', state: 'Z1', title: 'Ruhe', path: '/calendar', devices: ALL, steps: [rest] },
  // r14-ma1 (requirement 1a; N283): the ring of the one chosen element – a block, then a chip of the tray
  {
    view: 'kalender',
    state: 'Zein',
    title: 'Ein Element gewählt',
    path: '/calendar',
    devices: WIDE,
    missing: 'am Handy öffnet ein Block die Seite des Elements (Zustand „element“)',
    steps: [
      { key: 'Zein', title: 'erster Block gewählt (Detailkarte offen)', run: (ctx) => press(ctx, calendarBlock(ctx.page, 0)).then(() => settle(ctx.page)).then(() => discardTitle(ctx)), after: (ctx) => ctx.page.keyboard.press('Escape').then(() => settle(ctx.page, 300)) },
      { key: 'Zeinc', title: 'Chip der Ablage gewählt', run: chooseTrayChip },
    ],
  },
  // r14-gp (E35): the corner dots showed with the mouse only while it was over an element; r14-gk (E41, N293): the calendar
  // has none – the row stays as the picture that hovering shows the block's frame alone, no dots
  {
    view: 'kalender',
    state: 'Zh',
    title: 'Maus über einem Block',
    path: '/calendar',
    devices: ['maus'],
    missing: 'am Touch gibt es kein Darüberfahren',
    steps: [{ key: 'Zh', title: 'Maus über dem ersten Block', run: (ctx) => hoverOver(ctx, calendarBlock(ctx.page, 0)), keepPointer: true }],
  },
  // r14-ka1 (Auftrag runde14-1.0.2-teil-b Paket KA1, E14; N235 Frage 1 „Woche“): the week on the phone, about 49 px a day –
  // before the row „Stunden“ (Z5), whose choice the context keeps
  {
    view: 'kalender',
    state: 'Z1w',
    title: 'Woche am Handy',
    path: '/calendar',
    devices: ['handy'],
    missing: 'ab 768 px startet der Kalender ohnehin mit der Woche (E14)',
    steps: [{ key: 'Z1w', title: 'Woche', run: (ctx) => press(ctx, ctx.page.locator(SCENE).getByRole('button', { name: 'Woche', exact: true }).first()).then(() => settle(ctx.page)) }],
  },
  // r14-ka2 (Auftrag runde14-1.0.2-teil-b Paket KA2, E15; Attrappe A `kalender-A-Z1ablage-820x1180`, `-844x390`): where the tray is
  // the drawer (820t, 780t, 590t, 844q, 390 – and 360) the handle opens it over the grid; where it stands beside (1180t) the step
  // leaves the bar as it is
  {
    view: 'kalender',
    state: 'Z1s',
    title: 'Schublade offen',
    path: '/calendar',
    devices: ['touch', 'handy'],
    missing: 'mit der Maus ab 1024 px steht die Ablage daneben (E15)',
    steps: [
      {
        key: 'Z1s',
        title: 'Ablage als Schublade geöffnet',
        run: async (ctx) => {
          if ((await ctx.page.locator(`${SCENE} [data-caldrawer]`).count()) === 0) return settle(ctx.page);
          await press(ctx, ctx.page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first());
          await ctx.page.locator(`${SCENE} [data-caldrawer="open"]`).waitFor({ state: 'visible', timeout: WAIT });
          await settle(ctx.page, 400);
        },
      },
    ],
  },
  // r14-kr2 (Auftrag runde14-1.0.2-teil-d Paket KR2, E57 (2); N310): the window „Kategorien · Projekte“ from the tray – beside it
  // at 1440, at 390 the sheet (`npm run bildblatt -- --zustaende Zka --breiten 1440,390 kalender`)
  {
    view: 'kalender',
    state: 'Zka',
    // r14-kg2 (ME16): „+ Kategorie“ puts a field in place of the group's line (before: the window „Kategorien · Projekte“)
    title: 'Ablage: Feld „+ Kategorie“',
    path: '/calendar',
    devices: ALL,
    sheetOnly: true,
    steps: [
      {
        key: 'Zka',
        title: 'Feld „+ Kategorie“ bei „Projekte“ offen, „Reise“ getippt',
        run: async (ctx) => {
          if ((await ctx.page.locator(`${SCENE} [data-caldrawer]`).count()) > 0) {
            await press(ctx, ctx.page.getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first());
            await ctx.page.locator(`${SCENE} [data-caldrawer="open"]`).waitFor({ state: 'visible', timeout: WAIT });
            await settle(ctx.page, 400);
          }
          await press(ctx, ctx.page.locator(`${SCENE} [data-trayaction="label"]`).and(ctx.page.getByRole('button', { name: 'Kategorie in Projekte anlegen', exact: true })).first());
          await ctx.page.locator(`${SCENE} [data-traylabelfield]`).first().waitFor({ state: 'visible', timeout: WAIT });
          await ctx.page.keyboard.type('Reise');
          await settle(ctx.page, 400);
        },
        after: discard,
      },
    ],
  },
  {
    view: 'kalender',
    state: 'Z2',
    title: 'Block gewählt, Details rechts',
    path: '/calendar',
    devices: WIDE,
    missing: 'am Handy öffnet „Details“ eine eigene Seite (Zustand „element“)',
    steps: [{ key: 'Z2', title: 'erster Block mit Details', run: (ctx) => calendarDetails(ctx, 0) }],
  },
  {
    view: 'kalender',
    state: 'Z2b',
    title: 'Block gewählt, Details links',
    path: '/calendar',
    devices: WIDE,
    missing: 'am Handy öffnet „Details“ eine eigene Seite (Zustand „element“)',
    panelSide: { calendar: 'left' },
    steps: [{ key: 'Z2b', title: 'erster Block mit Details links', run: (ctx) => calendarDetails(ctx, 0) }],
  },
  // r14-sl1 (E17): the panel's wide stage (over the calendar 768–1327 px, 768–1023 the whole view), on both sides
  {
    view: 'kalender',
    state: 'Z2 breit',
    title: 'Block gewählt, Details rechts, Stufe breit',
    path: '/calendar',
    devices: WIDE,
    missing: 'am Handy öffnet „Details“ eine eigene Seite (Zustand „element“)',
    steps: [{ key: 'Z2breit', title: 'erster Block, Leiste breit', run: (ctx) => calendarDetails(ctx, 0).then(() => panelWide(ctx)), after: panelNarrowAgain }],
  },
  {
    view: 'kalender',
    state: 'Z2b breit',
    title: 'Block gewählt, Details links, Stufe breit',
    path: '/calendar',
    devices: WIDE,
    missing: 'am Handy öffnet „Details“ eine eigene Seite (Zustand „element“)',
    panelSide: { calendar: 'left' },
    steps: [{ key: 'Z2bbreit', title: 'erster Block, Details links, Leiste breit', run: (ctx) => calendarDetails(ctx, 0).then(() => panelWide(ctx)), after: panelNarrowAgain }],
  },
  // r14-sz (Abnahme (c), (h)): the edge in the middle of a drag, the panel at the most – each side its row
  {
    view: 'kalender',
    state: 'Ziehen',
    title: 'Kante ziehen (Maus gehalten), Details rechts',
    path: '/calendar',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    steps: [{ key: 'Zziehen', title: 'erster Block, Kante gezogen', run: (ctx) => calendarDetails(ctx, 0).then(() => calendarDrag(ctx)), after: panelDragEnd, keepPointer: true }],
  },
  {
    view: 'kalender',
    state: 'Ziehen b',
    title: 'Kante ziehen (Maus gehalten), Details links',
    path: '/calendar',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    panelSide: { calendar: 'left' },
    steps: [{ key: 'Zbziehen', title: 'erster Block, Details links, Kante gezogen', run: (ctx) => calendarDetails(ctx, 0).then(() => calendarDrag(ctx)), after: panelDragEnd, keepPointer: true }],
  },
  {
    view: 'kalender',
    state: 'Z2 Höchstbreite',
    title: 'Block gewählt, Details rechts, Höchstbreite',
    path: '/calendar',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    steps: [{ key: 'Z2max', title: 'erster Block, Leiste auf Höchstbreite', run: (ctx) => calendarDetails(ctx, 0).then(() => panelMost(ctx)), after: panelLeast }],
  },
  {
    view: 'kalender',
    state: 'Z2b Höchstbreite',
    title: 'Block gewählt, Details links, Höchstbreite',
    path: '/calendar',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    panelSide: { calendar: 'left' },
    steps: [{ key: 'Z2bmax', title: 'erster Block, Details links, Leiste auf Höchstbreite', run: (ctx) => calendarDetails(ctx, 0).then(() => panelMost(ctx)), after: panelLeast }],
  },
  {
    view: 'kalender',
    state: 'Z3',
    title: 'Titel im Block offen (Klick auf den Block)',
    path: '/calendar',
    devices: ALL,
    steps: [
      { key: 'Z3a', title: 'erster Block im Bild', run: (ctx) => pressTitle(ctx, calendarBlock(ctx.page, 0)).then(() => settle(ctx.page)), after: discard },
      { key: 'Z3b', title: 'zweiter Block im Bild', run: (ctx) => pressTitle(ctx, calendarBlock(ctx.page, 1)).then(() => settle(ctx.page)), after: discard },
    ],
  },
  // r14-kf (Auftrag runde14-1.0.2-teil-c Paket KF, E32; N257): the detail card of an item whose column has no categories –
  // „Ohne Kategorie“ and „+ Kategorie“ (`npm run bildblatt -- --zustaende Zkd --breiten 1440 kalender`)
  {
    view: 'kalender',
    state: 'Zkd',
    title: 'Detailkarte ohne Kategorien („Kino mit Tim“, Spalte „Familie & Freunde“)',
    path: '/calendar',
    devices: WIDE,
    missing: 'am Handy öffnet ein Block die Details als Seite (keine Detailkarte; Zustand Zk)',
    sheetOnly: true,
    steps: [
      {
        key: 'Zkd',
        title: 'Detailkarte von „Kino mit Tim“',
        run: async (ctx) => {
          await press(ctx, calendarBlock(ctx.page, 'el-kino'));
          await ctx.page.locator(`${SCENE} [data-detailcard]`).first().waitFor({ state: 'visible', timeout: WAIT });
          await settle(ctx.page);
        },
        after: discard,
      },
    ],
  },
  // r14-al2 (E51; N283, N214): a chosen place with „Aufgabe“, „Termin“ and the column's chip (1440, 820t, 390), its chip's
  // menu (1440) – `npm run bildblatt -- --zustaende Zfl,Zsp --breiten 1440,820t,390 kalender`
  {
    view: 'kalender',
    state: 'Zfl',
    title: 'Fläche gewählt',
    path: '/calendar',
    devices: ALL,
    steps: [{ key: 'Zfl', title: 'freie Fläche in „Nachmittag“ gewählt', run: chooseCalendarPlace, after: closeMenu }],
  },
  // r14-ak (E62, Abnahme (d)): the three places where the old forms left parts out – the same ring and bar there (Zfs after Z5)
  {
    view: 'kalender',
    state: 'Zfg',
    title: 'Ganztägig gewählt',
    path: '/calendar',
    devices: ALL,
    sheetOnly: true,
    steps: [{ key: 'Zfg', title: 'freie Fläche in „Ganztägig“ neben einem Eintrag gewählt', run: async (ctx) => chooseAt(ctx, await freeFootOf(ctx.page, true), 'Ganztägig'), after: closeMenu }],
  },
  {
    view: 'kalender',
    state: 'Zfv',
    title: 'Vormittag mit Block gewählt',
    path: '/calendar',
    devices: ALL,
    sheetOnly: true,
    steps: [{ key: 'Zfv', title: 'freie Fläche in „Vormittag“ unter einem Block gewählt', run: async (ctx) => chooseAt(ctx, await freeFootOf(ctx.page, false), 'Vormittag mit Block'), after: closeMenu }],
  },
  {
    view: 'kalender',
    state: 'Zsp',
    title: 'Spalten-Menü offen',
    path: '/calendar',
    devices: ['maus'],
    missing: 'das Menü ist am Touch dasselbe; Pflichtbild nur bei 1440 (Auftrag AL2)',
    sheetOnly: true,
    steps: [{ key: 'Zsp', title: 'Spalten-Chip der gewählten Fläche gedrückt', run: openSpotColumnMenu, after: (ctx) => closeMenu(ctx).then(() => closeMenu(ctx)) }],
  },
  {
    view: 'kalender',
    state: 'Z4',
    title: 'Menü „Ansicht“ offen',
    path: '/calendar',
    devices: ALL,
    steps: [{ key: 'Z4', title: 'Menü „Ansicht“', run: (ctx) => openViewMenu(ctx) }],
  },
  // r14-kr3 (Auftrag runde14-1.0.2-teil-d Paket KR3, E58): a column hidden, „Ausgeblendete Spalten zeigen“ on – its row says so
  {
    view: 'kalender',
    state: 'Z4s',
    title: 'Menü „Ansicht“ offen, eine Spalte ausgeblendet und im Kalender gezeigt',
    path: '/calendar',
    devices: ALL,
    steps: [{ key: 'Z4s', title: 'Menü „Ansicht“, erste Spalte ausgeblendet', run: menuWithHiddenColumn, after: hiddenColumnBack }],
  },
  // r14-mt (Auftrag runde14-1.0.2-teil-c Paket MT, E26, E24): the first block in view held and let go without a move – its menu
  {
    view: 'kalender',
    state: 'Z4h',
    title: 'Menü nach Halten offen (Touch)',
    path: '/calendar',
    devices: ['touch', 'handy'],
    missing: HOLD_MISSING,
    touchOnly: true,
    steps: [{ key: 'Z4h', title: 'Block gehalten und losgelassen', run: (ctx) => holdMenu(ctx, calendarBlock(ctx.page, 0)), after: closeMenu }],
  },
  // r14-mw (E25): the sheet „Verschieben nach“ of the first block in view (right click, at the touch held)
  {
    view: 'kalender',
    state: 'Z4v',
    title: 'Blatt „Verschieben nach“ offen',
    path: '/calendar',
    devices: ALL,
    steps: [{ key: 'Z4v', title: 'Blatt „Verschieben nach“ eines Blocks', run: (ctx) => moveSheet(ctx, calendarBlock(ctx.page, 0)), after: closeMenu }],
  },
  {
    view: 'kalender',
    state: 'Z5',
    title: 'Stunden',
    path: '/calendar',
    // r13-gk2: the switch stands in the calendar's head in every width (the phone: a pair of symbols)
    devices: ALL,
    steps: [
      {
        key: 'Z5',
        title: 'Stunden-Ansicht',
        // r14-ka1 (requirement 5): where the head has no room for the switch (the phone at 390 and 360, across) through the menu
        run: calendarHours,
      },
    ],
  },
  // r14-ak (E62, Abnahme (d)): last of the calendar's rows with Z5 – the context keeps „Stunden“
  {
    view: 'kalender',
    state: 'Zfs',
    title: 'Stunden kurz vor einem Block gewählt',
    path: '/calendar',
    devices: ALL,
    sheetOnly: true,
    steps: [{ key: 'Zfs', title: 'freie Fläche in „Stunden“ 15 min vor einem Block gewählt', run: chooseBeforeBlock, after: closeMenu }],
  },
  // r14-kw (KE6): the window „Springen zu“ in „Woche“ (the weeks' choices) and in „Tag“ (Heute and Morgen before them) – the context
  // keeps the view, so last of the calendar's rows
  {
    view: 'kalender',
    state: 'Zwahl',
    title: 'Wochenwahl offen',
    path: '/calendar',
    devices: ALL,
    sheetOnly: true,
    steps: [
      { key: 'Zwahl', title: '„Springen zu“ in „Woche“', run: (ctx) => openCalendarPicker(ctx, 'Woche'), after: closeMenu },
      { key: 'Zwahlt', title: '„Springen zu“ in „Tag“', run: (ctx) => openCalendarPicker(ctx, 'Tag'), after: closeMenu },
    ],
  },
  // ------------------------------------------------------------------------------------------------ Pinnwand
  { view: 'pinnwand', state: 'Z1', title: 'Ruhe', path: '/pinnwand', devices: ALL, steps: [rest] },
  {
    view: 'pinnwand',
    state: 'Z2',
    title: 'Karte gewählt (Maus: Details mit I)',
    path: '/pinnwand',
    devices: ALL,
    steps: [{ key: 'Z2', title: 'Karte gewählt', run: pinboardDetails }],
  },
  {
    view: 'pinnwand',
    state: 'Z2b',
    title: 'Karte gewählt, Details links (Maus)',
    path: '/pinnwand',
    devices: ['maus'],
    missing: 'die Details der Pinnwand öffnen am Touch nicht über die Taste I',
    panelSide: { canvas: 'left' },
    steps: [{ key: 'Z2b', title: 'Karte gewählt, Details links', run: pinboardDetails }],
  },
  // r14-gl6 (Auftrag runde14-1.1-grundlagen Paket GL6, N378): writing in a note – its toolbar above it and, since GL6, its bottom
  // pill (G-E16); the fixed-height note whose text does not fit and the toolbar of a note at the area's top edge only in the sheet
  {
    view: 'pinnwand',
    state: 'Z3',
    title: 'Schreiben in der Notiz (Leiste über der Karte, Pillen)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy schreibt eine Notiz auf ihrer eigenen Seite',
    steps: [{ key: 'Z3', title: 'Notiz „Nicht vergessen“ im Schreiben', run: (ctx) => pinboardWriteNote(ctx), after: pinboardWriteEnd }],
  },
  {
    view: 'pinnwand',
    state: 'Z3f',
    title: 'Notiz mit fester Höhe, ihr Text länger (Verlauf und „Ganz zeigen“ seit GL6)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy zeigt die Pinnwand dieselbe Karte; das Bild kommt aus den breiten Geräten',
    sheetOnly: true,
    steps: [{ key: 'Z3f', title: 'Notiz „Ideen fürs Cover“ 96 hoch', run: (ctx) => pinboardCardHeight(ctx, COVER_NOTE, 96), after: (ctx) => pinboardCardHeight(ctx, COVER_NOTE, undefined) }],
  },
  {
    view: 'pinnwand',
    state: 'Z3l',
    title: 'Schreiben in einer Notiz an der Oberkante der Fläche (die Leiste bleibt im Bild)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy schreibt eine Notiz auf ihrer eigenen Seite',
    sheetOnly: true,
    steps: [
      {
        key: 'Z3l',
        title: 'Notiz „Ideen fürs Cover“ 8 px unter der Oberkante im Schreiben',
        // x 168: the note 200 px from the area's left edge, right of the pinboard chip „Allgemein“ (at x 300 it lay under the chip
        // at 1180 × 820 and the press reached the chip)
        run: (ctx) => pinboardCamera(ctx, { x: 168, y: -8, zoom: 1 }).then(() => pinboardWriteNote(ctx, 'Ideen fürs Cover')),
        after: (ctx) => pinboardWriteEnd(ctx).then(() => pinboardCamera(ctx, null)),
      },
    ],
  },
  // r14-gl6 Nachbesserung (R14-GL6-G1, G3; Robin's picture N378-1): a high note at the area's top written in – the camera gives its
  // toolbar the room above it; the note of a fixed height written in – its text scrolls inside without a bar (also in the guard)
  {
    view: 'pinnwand',
    state: 'Z3h',
    title: 'Hohe Notiz an der Oberkante im Schreiben (Leiste über der Karte, nie auf dem Text)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy schreibt eine Notiz auf ihrer eigenen Seite',
    sheetOnly: true,
    steps: [
      {
        key: 'Z3h',
        title: 'Notiz „Ideen fürs Cover“ 320 hoch, 24 px unter der Oberkante, im Schreiben',
        run: (ctx) =>
          pinboardCardHeight(ctx, COVER_NOTE, 320)
            .then(() => pinboardCamera(ctx, { x: 168, y: -24, zoom: 1 }))
            .then(() => pinboardWriteNote(ctx, 'Ideen fürs Cover'))
            .then(() => settle(ctx.page, 900)),
        after: (ctx) =>
          pinboardWriteEnd(ctx)
            .then(() => pinboardCamera(ctx, null))
            .then(() => pinboardCardHeight(ctx, COVER_NOTE, undefined)),
      },
    ],
  },
  {
    view: 'pinnwand',
    state: 'Z3fs',
    title: 'Notiz mit fester Höhe im Schreiben (scrollt innen ohne eigene Leiste, Verlauf unten)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy schreibt eine Notiz auf ihrer eigenen Seite',
    steps: [
      {
        key: 'Z3fs',
        title: 'Notiz „Ideen fürs Cover“ 96 hoch im Schreiben',
        run: (ctx) =>
          pinboardCardHeight(ctx, COVER_NOTE, 96)
            .then(() => pinboardWriteNote(ctx, 'Ideen fürs Cover'))
            .then(() => settle(ctx.page, 900)),
        // the camera the writing left (100 %, stored) forgotten as after Z3l and Z3h: the next rows choose the first card in view
        // by its lower left corner, which then lay left of the window (the guard's Z2 breit at 1024 and 820)
        after: (ctx) =>
          pinboardWriteEnd(ctx)
            .then(() => pinboardCamera(ctx, null))
            .then(() => pinboardCardHeight(ctx, COVER_NOTE, undefined)),
      },
    ],
  },
  // r14-sl1 (E17): the panel's wide stage over the pinboard (768–1023 px the whole view); Nachbesserung R14-SL1-B4 (Abnahme (h)
  // „Pinnwand Z2 schmal und breit in allen Breiten ab 768 px“): at the touch the panel opens on the card's „⋯ › Details“
  // (pinboardPanel) – its narrow stage first (Z2schmal, only there: with the mouse Z2 shows it), then wide; on both sides
  {
    view: 'pinnwand',
    state: 'Z2 breit',
    title: 'Karte gewählt, Details rechts, Stufe breit (Touch: erst schmal über „⋯ › Details“)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy sind die Details eine eigene Seite (keine Stufen)',
    steps: [
      { key: 'Z2schmal', title: 'Karte gewählt, „⋯ › Details“, Leiste schmal', run: pinboardPanel, devices: ['touch'] },
      { key: 'Z2breit', title: 'Karte gewählt, Leiste breit', run: (ctx) => pinboardPanel(ctx).then(() => panelWide(ctx)), after: panelNarrowAgain },
    ],
  },
  {
    view: 'pinnwand',
    state: 'Z2b breit',
    title: 'Karte gewählt, Details links, Stufe breit (Touch: erst schmal über „⋯ › Details“)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy sind die Details eine eigene Seite (keine Stufen)',
    panelSide: { canvas: 'left' },
    steps: [
      { key: 'Z2bschmal', title: 'Karte gewählt, Details links, „⋯ › Details“, Leiste schmal', run: pinboardPanel, devices: ['touch'] },
      { key: 'Z2bbreit', title: 'Karte gewählt, Details links, Leiste breit', run: (ctx) => pinboardPanel(ctx).then(() => panelWide(ctx)), after: panelNarrowAgain },
    ],
  },
  // r14-sz (Abnahme (h)): the panel at the most over the pinboard (half the window) – each side its row
  {
    view: 'pinnwand',
    state: 'Z2 Höchstbreite',
    title: 'Karte gewählt, Details rechts, Höchstbreite',
    path: '/pinnwand',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    steps: [{ key: 'Z2max', title: 'Karte gewählt, Leiste auf Höchstbreite', run: (ctx) => pinboardPanel(ctx).then(() => panelMost(ctx)), after: panelLeast }],
  },
  {
    view: 'pinnwand',
    state: 'Z2b Höchstbreite',
    title: 'Karte gewählt, Details links, Höchstbreite',
    path: '/pinnwand',
    devices: ['maus'],
    missing: MOUSE_ONLY,
    panelSide: { canvas: 'left' },
    steps: [{ key: 'Z2bmax', title: 'Karte gewählt, Details links, Leiste auf Höchstbreite', run: (ctx) => pinboardPanel(ctx).then(() => panelMost(ctx)), after: panelLeast }],
  },
  {
    view: 'pinnwand',
    state: 'Z4',
    title: 'Menü der Seite offen: „Pinnwände“ (Insel oben links) und „Ansicht“ (am Handy mit der Pinnwand-Wahl)',
    path: '/pinnwand',
    devices: ALL,
    steps: [
      { key: 'Z4', title: 'Menü „Pinnwände“', devices: WIDE, run: (ctx) => openViewMenu(ctx, /^Pinnwände:/), after: (ctx) => ctx.page.keyboard.press('Escape').then(() => settle(ctx.page, 300)) },
      // r13-gk3 (SPEZ N187 §3.2): the menu „Ansicht“ in every width – on the phone it starts with „Pinnwand · <Name> ›“
      { key: 'Z4b', title: 'Menü „Ansicht“', run: (ctx) => openViewMenu(ctx) },
    ],
  },
  // r14-mf (Auftrag runde14-1.0.2-teil-c Paket MF, E23, E24): the card menu of an element card – flat, its rows under „Element“
  {
    view: 'pinnwand',
    state: 'Z4k',
    title: 'Kartenmenü der Pinnwand offen (Element-Karte; Maus und Touch am „⋯“ der Karte, am Handy im Kopf ihrer Seite)',
    path: '/pinnwand',
    devices: ALL,
    steps: [{ key: 'Z4k', title: 'Kartenmenü einer Element-Karte', run: pinboardCardMenu, after: (ctx) => ctx.page.keyboard.press('Escape').then(() => settle(ctx.page, 300)) }],
  },
  // r14-mw (E25): the sheet „Verschieben nach“ of an element card (its card menu, „Verschieben nach …“)
  {
    view: 'pinnwand',
    state: 'Z4v',
    title: 'Blatt „Verschieben nach“ offen (Element-Karte über ihr Kartenmenü)',
    path: '/pinnwand',
    devices: ALL,
    steps: [{ key: 'Z4v', title: 'Blatt „Verschieben nach“ einer Element-Karte', run: (ctx) => pinboardCardMenu(ctx).then(() => moveSheet(ctx)), after: (ctx) => ctx.page.keyboard.press('Escape').then(() => settle(ctx.page, 300)) }],
  },
  {
    view: 'pinnwand',
    state: 'Z5',
    title: 'Modus: Touch „Mehrere auswählen“, Maus „Liste“ (das Werkzeug „Pfeil“ kommt mit GK4)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy wie am Touch („Mehrere auswählen“ im Menü „Ansicht“); das Bild kommt aus den breiten Geräten',
    steps: [
      {
        key: 'Z5',
        title: 'Mehrere auswählen (Touch) bzw. Liste (Maus)',
        run: async (ctx) => {
          if (ctx.device === 'touch') {
            // r13-gk2: the touch mode is a row of the menu „Ansicht“; a bar above the tools shows it and ends it
            await viewMenuRow(ctx, 'Mehrere auswählen');
            await ctx.page.locator(`${SCENE} [data-canvasisland="mode"]`).waitFor({ state: 'visible', timeout: WAIT });
          } else {
            // r13-gk3: „Als Liste zeigen“ is a switch of the menu „Ansicht“ (it stays open; Esc closes it)
            await viewMenuRow(ctx, 'Als Liste zeigen');
            await ctx.page.keyboard.press('Escape');
          }
          await settle(ctx.page);
        },
      },
    ],
  },
  {
    view: 'pinnwand',
    state: 'Z5c',
    title: 'Werkzeug „Pfeil“ (r13-gk4): Maus mit Entwurf von Karte zu Karte, Touch und Handy mit den vier Punkten der getippten Karte',
    path: '/pinnwand',
    devices: ALL,
    steps: [{ key: 'Z5c', title: 'Werkzeug „Pfeil“', run: arrowTool, after: arrowToolEnd, keepPointer: true }],
  },
  // r14-pw (Auftrag runde14-1.0.2-teil-c Paket PW, E27, E28; Abnahme (i)): the pills beside an arrow and while pulled – in the
  // picture sheet at 1440, 1180t and 820t (`--zustaende Zp,Zz --breiten 1440,1180t,820t`); the pull is held, so the guard skips it
  {
    view: 'pinnwand',
    state: 'Zp',
    title: 'Karte gewählt, Pfeil endet an ihrer rechten Kante (Pillen neben der Mitte)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy „Größe ändern“ im Kartenmenü (keine Pillen ohne diese Wahl)',
    steps: [{ key: 'Zp', title: 'Karte mit Pfeil rechts gewählt', run: pinboardArrowRight, after: (ctx) => ctx.page.keyboard.press('Escape').then(() => ctx.page.keyboard.press('Control+z')).then(() => settle(ctx.page, 300)) }],
  },
  {
    view: 'pinnwand',
    state: 'Zz',
    title: 'Ziehen der rechten Pille über die alte Grenze (Element-Karte, ohne Sync-Ziel)',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy „Größe ändern“ im Kartenmenü (keine Pillen ohne diese Wahl)',
    sheetOnly: true,
    steps: [{ key: 'Zz', title: 'Rechte Pille gezogen (gehalten)', run: pinboardPullRight, after: pinboardPullEnd, keepPointer: true }],
  },
  // r14-kw (R14-SCHLUSS-P1): the submenu „Zeitbereich“ of a card's fields with one chosen – every row's times end on one line; last of
  // the pinboard's rows, it gives the card a day and a time range
  {
    view: 'pinnwand',
    state: 'Z4z',
    title: 'Felder einer Element-Karte: Untermenü „Zeitbereich“ mit Wahl',
    path: '/pinnwand',
    devices: WIDE,
    missing: 'am Handy hat die Karte keine Feldzeile (ihre Seite trägt die Felder)',
    sheetOnly: true,
    steps: [{ key: 'Z4z', title: 'Felder › Zeitbereich', run: cardRangeMenu, after: (ctx) => ctx.page.keyboard.press('Escape').then(() => ctx.page.keyboard.press('Escape')).then(() => settle(ctx.page, 300)) }],
  },
  // Z3 (Titel einer Pinnwand-Karte): eine Element-Karte öffnet ihren Titel mit der Wahl – das zeigt Z2 nicht; offen
  // ------------------------------------------------------------------------------------------------ Markdown (Dateien)
  { view: 'dateien', state: 'Z1', title: 'Ruhe', path: '/dateien', devices: ALL, steps: [rest] },
  {
    view: 'dateien',
    state: 'Z2',
    title: 'Dokument gewählt (Liste und Editor)',
    path: '/dateien',
    devices: ALL,
    steps: [{ key: 'Z2', title: '„Fotobuch“ offen', run: libraryDocument }],
  },
  {
    view: 'dateien',
    state: 'Z4',
    title: 'Menü „Ansicht“ offen',
    path: '/dateien',
    devices: ALL,
    steps: [{ key: 'Z4', title: 'Menü „Ansicht“', run: (ctx) => openViewMenu(ctx) }],
  },
  {
    view: 'dateien',
    state: 'Z6',
    title: 'Leere Liste (Suche ohne Treffer)',
    path: '/dateien',
    devices: ALL,
    sheetOnly: true,
    steps: [
      {
        key: 'Z6',
        title: 'Suche ohne Treffer',
        run: async (ctx) => {
          const search = ctx.page.locator(`${SCENE} [data-library] input`).first();
          await press(ctx, search);
          await ctx.page.keyboard.type('zzzz');
          await settle(ctx.page, 600);
        },
      },
    ],
  },
  // ------------------------------------------------------------------------------------------------ Seiten außerhalb der Ansichten
  { view: 'einstellungen', state: 'Z1', title: 'Einstellungen', path: '/settings', devices: ALL, steps: [rest] },
  // r14-gl5 Sammelrunde (R14-GL5-B5, G3; Abnahme GL5 „Einstellungen mit der neuen Zeile bei 1440, 820t und 390, hell und dunkel“):
  // the settings paged to their end, where „Fehlersuche“ stands – only the sheet
  {
    view: 'einstellungen',
    state: 'Ze',
    title: 'Einstellungen bis zum Ende (Abschnitt „Fehlersuche“, seit GL5)',
    path: '/settings',
    devices: ALL,
    widths: ['1440', '820t', '390'],
    sheetOnly: true,
    steps: [{ ...rest, key: 'Ze', scroll: (ctx) => ctx.page.locator('body') }],
  },
  { view: 'abgleich', state: 'Z1', title: 'Sync & Geräte', path: '/sync', devices: ALL, steps: [rest] },
  { view: 'element', state: 'Z1', title: 'Details als Seite („Team-Runde“)', path: '/item/el-team-runde', devices: ALL, steps: [rest] },
  // r14-kr3 (Auftrag runde14-1.0.2-teil-d Paket KR3, E60): the phone's page of an element as a tap opens it
  {
    view: 'element',
    state: 'Zseite',
    title: 'Handy: Seite des Elements, aus dem Wochenboard geöffnet',
    path: '/',
    devices: ['handy'],
    missing: 'ab 768 px sind die Details die Leiste (Zustand „wochenboard“ Z2)',
    ready: 'text=/KW \\d+/',
    steps: [{ key: 'Zseite', title: 'ein Element angetippt', run: elementPage }],
  },
  // r14-dz (E45, E46): the item page from „Zeit“ to its end, and with the duration's choice open
  {
    view: 'element',
    state: 'Z2d',
    title: 'Details als Seite ab „Zeit“ („Team-Runde“ 09:30–10:15): ans Ende gerollt, Auswahl der Dauer offen',
    path: '/item/el-team-runde',
    devices: ['handy'],
    missing: 'ab 768 px sind die Details die Leiste (Zustand „wochenboard“ Z2d)',
    steps: [
      { key: 'Z2d1', title: 'ans Ende gerollt', run: detailsToEnd },
      { key: 'Z2d3', title: 'Auswahl der Dauer offen', run: durationChoiceOpen, after: closeMenu },
    ],
  },
  { view: 'dokument', state: 'Z1', title: 'Dokument als Seite („Fotobuch“)', path: '/doc/dok-fotobuch', devices: ALL, steps: [rest] },
  // ------------------------------------------------------------------------------------- Zv und Profil „Robin“ (Vorbereitung Lauf r27)
  // Zv (GP-04, GP-11): the board past the load edge and the calendar from there; the phone's board pages week by week (no load
  // edge). Only the picture sheet – the guard checks Z1 to Z5. Each in a fresh context (ownContext): the calendar shows its defaults
  // (mode „Zeitbereiche“, its span) in every width and scope, whatever the context's earlier rows chose. r14-gl5 Sammelrunde
  // (R14-GL5-G3): with the profile „Robin“ (his data's form: empty weeks in the past), to KW 40 of the year before (pastTarget), at
  // 2560, 1440, 1180t and 820t.
  {
    view: 'wochenboard',
    state: 'Zv',
    title: 'Vergangenheit (Profil „Robin“): bis KW 40 des Vorjahrs hochgescrollt, über den Laderand hinaus (GP-04)',
    path: '/',
    devices: WIDE,
    missing: 'das Handy-Board blättert wochenweise (kein Laderand)',
    profile: 'robin',
    widths: PAST_WIDTHS,
    sheetOnly: true,
    ownContext: true,
    steps: [{ key: 'Zv', title: 'KW 40 des Vorjahrs oben, Fenster gewachsen', run: toPast }],
  },
  {
    view: 'kalender',
    state: 'Zv',
    title: 'Vergangenheit (Profil „Robin“): Board bis KW 40 des Vorjahrs, dann Kalender (GP-11)',
    path: '/',
    ready: READY.wochenboard,
    devices: WIDE,
    missing: 'das Handy-Board blättert wochenweise (kein Laderand)',
    profile: 'robin',
    widths: PAST_WIDTHS,
    sheetOnly: true,
    ownContext: true,
    steps: [{ key: 'Zv', title: 'Board in KW 40 des Vorjahrs, Wechsel zum Kalender', run: pastToCalendar }],
  },
  // the profile „Robin“ (4 columns, few elements, an empty week): R1 rest, R2 today's appointment chosen with its details
  {
    view: 'tagesplan',
    state: 'R',
    title: 'Profil „Robin“: Ruhe; heutiger Termin gewählt, Details',
    path: '/tagesplan',
    devices: WIDE,
    missing: ROBIN_MISSING,
    profile: 'robin',
    widths: ROBIN_WIDTHS,
    sheetOnly: true,
    steps: [
      { ...rest, key: 'R1', title: 'Profil „Robin“: Ruhe' },
      { key: 'R2', title: 'Profil „Robin“: „Zahnarzt Kontrolle“ gewählt, Details', run: robinDayPlanDetails },
    ],
  },
  {
    view: 'wochenboard',
    state: 'R',
    title: 'Profil „Robin“: Ruhe; heutiger Termin gewählt, Details',
    path: '/',
    devices: WIDE,
    missing: ROBIN_MISSING,
    profile: 'robin',
    widths: ROBIN_WIDTHS,
    sheetOnly: true,
    steps: [
      { ...rest, key: 'R1', title: 'Profil „Robin“: Ruhe' },
      { key: 'R2', title: 'Profil „Robin“: „Zahnarzt Kontrolle“ gewählt', run: (ctx) => chooseCard(ctx, boardCard(ctx.page, ROBIN.item)) },
    ],
  },
  {
    view: 'kalender',
    state: 'R',
    title: 'Profil „Robin“: Ruhe; heutiger Termin gewählt, Details',
    path: '/calendar',
    devices: WIDE,
    missing: ROBIN_MISSING,
    profile: 'robin',
    widths: ROBIN_WIDTHS,
    sheetOnly: true,
    steps: [
      { ...rest, key: 'R1', title: 'Profil „Robin“: Ruhe' },
      { key: 'R2', title: 'Profil „Robin“: „Zahnarzt Kontrolle“ mit Details', run: (ctx) => calendarDetails(ctx, ROBIN.item) },
    ],
  },
  {
    view: 'pinnwand',
    state: 'R',
    title: 'Profil „Robin“: Ruhe; erste Notiz gewählt',
    path: '/pinnwand',
    devices: WIDE,
    missing: ROBIN_MISSING,
    profile: 'robin',
    widths: ROBIN_WIDTHS,
    sheetOnly: true,
    steps: [
      { ...rest, key: 'R1', title: 'Profil „Robin“: Ruhe' },
      { key: 'R2', title: 'Profil „Robin“: Karte gewählt', run: pinboardDetails },
    ],
  },
];

// ---------------------------------------------------------------------------------------------------- Prüfprofil „voll“ (r14-gf12)
// Auftrag runde14-1.0.1 Paket GF12 requirement 2 (N218, N222):
// the same views with the test profile „voll“ (src/core/store/seedVoll.ts, `?seed=voll`) – every view and every panel, the panels
// scrolled to their end in the picture sheet (Step.scroll). The picture sheet takes them with --voll, the guard spec
// tests/web/waechter-voll.spec.ts walks them. The ids below are the profile's (seedVoll.ts FULL_ITEM_ID …; this file is read
// by Node without the app's modules, so they are written here once).

/** The profile's ids (seedVoll.ts). */
export const FULL = { item: 'voll-alles', task: 'voll-aufgabe', series: 'voll-reihe', itemTitle: 'Küchenrenovierung', docTitle: /^Unterlagen Donaudampf/ } as const;

/** Loads the profile „voll“ into the page's browser data (the next loads of the context keep it). */
export async function loadFullProfile(page: Page): Promise<void> {
  await page.goto('/?seed=voll');
  await page.getByText('Testdaten geladen (seed=voll)').first().waitFor({ state: 'visible', timeout: 60_000 });
  await settle(page, 300);
}

/** The details panel of the shown view (in the flow or over it). */
export function detailsPanel(page: Page): Locator {
  return page.locator(`${SCENE} [data-panel="details"], ${SCENE} [data-overlay="details"]`).filter({ visible: true }).first();
}

/** The block of the full appointment in the calendar's page, else (the phone's day or three days) the first block in view. */
async function fullBlock(page: Page): Promise<Locator> {
  const own = calendarBlock(page, FULL.item);
  return (await own.count()) > 0 ? own : calendarBlock(page, 0);
}

/**
 * The board scrolled to the year's turn: the row of KW 52 near the top (KW 53 and 1 below it). The board keeps its own scroll
 * position (a scrollTop set from outside is taken back by its start anchor), so the wheel scrolls it like a user: page by page
 * until the row has mounted, then by the rest.
 */
async function toYearTurn(ctx: StepContext, week = 'W52'): Promise<void> {
  const { page } = ctx;
  const vh = page.viewportSize()?.height ?? 800;
  const vw = page.viewportSize()?.width ?? 1200;
  const row = page.locator(`${SCENE} [data-boardweek$="-${week}"]`).first();
  await page.mouse.move(Math.round(vw * 0.6), Math.round(vh * 0.6));
  for (let i = 0; i < 60; i++) {
    const top = (await row.count()) > 0 ? ((await row.boundingBox())?.y ?? null) : null;
    if (top !== null && top >= 40 && top <= vh * 0.4) break;
    await page.mouse.wheel(0, top === null ? Math.round(vh * 0.8) : Math.round(top - vh * 0.15));
    await settle(page, 150);
  }
  await settle(page, 600);
}

/** The details of a board card (in the flow or over the board); the board's routine card by its series. */
async function boardDetails(ctx: StepContext, card: Locator): Promise<void> {
  await chooseCard(ctx, card);
  await detailsPanel(ctx.page).waitFor({ state: 'visible', timeout: WAIT });
  await settle(ctx.page);
}

/**
 * r14-kf: the details of „Kino mit Tim“ (column without categories) – the board's panel, on the phone the item's page. r14-kg1
 * (Form E): the category choice's „+“ is named „Neue Kategorie“ (Sammelrunde 1.1-M, R14-KG1-B1: before „Kategorie anlegen“, gone
 * since KG1 – Zk and Zkf failed in every picture sheet).
 */
async function kinoDetails(ctx: StepContext): Promise<Locator> {
  if (ctx.device === 'handy') return itemPageDetails(ctx, 'el-kino');
  await boardDetails(ctx, boardCard(ctx.page, 'el-kino'));
  return detailsPanel(ctx.page);
}

/** An item's details by its route: on the phone its page, from 768 px the board with the details panel (`/?item=`). */
async function itemPageDetails(ctx: StepContext, id: string): Promise<Locator> {
  if (ctx.device === 'handy') {
    await ctx.page.goto(`/item/${id}`);
    await ctx.page.getByRole('button', { name: NEW_CATEGORY, exact: true }).filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
    await settle(ctx.page, 900);
    return ctx.page.locator('body');
  }
  await ctx.page.goto(`/?item=${id}`);
  await detailsPanel(ctx.page).waitFor({ state: 'visible', timeout: 60_000 });
  await settle(ctx.page, 900);
  return detailsPanel(ctx.page);
}

/** „+“ of the details' category choice (r14-kg1). */
const NEW_CATEGORY = 'Neue Kategorie';

/** r14-kf (E32), r14-kg1: the field of a new category open in the details, a name typed. */
async function typeNewCategory(ctx: StepContext, details: Locator): Promise<void> {
  await press(ctx, details.getByRole('button', { name: NEW_CATEGORY, exact: true }).filter({ visible: true }).first());
  const field = ctx.page.getByLabel('Name der neuen Kategorie', { exact: true }).filter({ visible: true }).first();
  await field.waitFor({ state: 'visible', timeout: WAIT });
  await field.pressSequentially('Konzerte');
  await settle(ctx.page, 400);
}

/** r14-kf (E32): the field beside „+“ – „Kino mit Tim“ has only „Ohne“, so „+“ has room beside it. */
async function newLabelField(ctx: StepContext): Promise<void> {
  await typeNewCategory(ctx, await kinoDetails(ctx));
}

/**
 * Sammelrunde 1.1-M (R14-KG1-B1): the field in a row of its own – „Lieblingsfotos wählen“ in „Projekte“ (stages Plan, Do, Done;
 * „Ohne“, „Fotobuch“, „Skiurlaub“): „+“ stands at the row's end with too little room beside it.
 */
async function newLabelFieldRow(ctx: StepContext): Promise<void> {
  await typeNewCategory(ctx, await itemPageDetails(ctx, 'el-lieblingsfotos'));
}

/**
 * r14-kf (E33), r14-kg1 (Form E): the window „Kategorien · Familie & Freunde“ from the menu at the column's head (before KG1 from a
 * link in the details, gone since) – a right click with the mouse, a finger held at the touch; on the phone the column's title in
 * the week's page, the window then the sheet from below.
 */
async function columnLabelsWindow(ctx: StepContext): Promise<void> {
  const page = ctx.page;
  // on the phone the first column, whose title is in view as the page opens (a finger held on a title scrolled into view missed it)
  const name = ctx.device === 'handy' ? 'Arbeit' : 'Familie & Freunde';
  // the phone's week pages lie side by side: the title on the page in view (the others have a box too, beside the window)
  const heads = ctx.device === 'handy' ? page.locator(`[role="button"][aria-label="${name}, ausgeklappt"]`) : page.locator(`[aria-label^="Spalte ${name},"]`).filter({ visible: true });
  const width = page.viewportSize()?.width ?? 0;
  let b: { x: number; y: number; width: number; height: number } | null = null;
  for (const h of await heads.all()) {
    const box = await h.boundingBox();
    if (box && box.width > 0 && box.x >= 0 && box.x + box.width <= width + 0.5) {
      await h.scrollIntoViewIfNeeded({ timeout: WAIT });
      b = await h.boundingBox();
      break;
    }
  }
  if (!b) throw new Error(`kein Spaltenkopf „${name}“ im Bild`);
  const at = { x: b.x + Math.min(60, b.width / 2), y: b.y + b.height / 2 };
  const menu = page.getByRole('menu', { name: `Spalte: ${name}` });
  if (!touchInput(ctx)) await page.mouse.click(at.x, at.y, { button: 'right' });
  else {
    // a finger held until the menu comes (the app opens it after its hold time), then lifted where it was
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, id: 1 }] });
      await page.waitForTimeout(750);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
  }
  await menu.waitFor({ state: 'visible', timeout: WAIT });
  await settle(page, 300);
  await press(ctx, menu.getByRole('menuitem', { name: 'Kategorien bearbeiten', exact: true }));
  await page.getByRole('dialog', { name: `Kategorien · ${name}`, exact: true }).waitFor({ state: 'visible', timeout: WAIT });
  await settle(page);
}

const panelScroll = (ctx: StepContext): Locator => detailsPanel(ctx.page);
const pageScroll = (ctx: StepContext): Locator => ctx.page.locator('body');
/**
 * R14-GF12-B1: an item's own route is a page only at the phone's layout; from 768 px it opens the board with the details panel over
 * it, and the tallest scroll box under `body` is the board behind it – there the panel is what scrolls.
 */
const itemRouteScroll = (ctx: StepContext): Locator => (ctx.device === 'handy' ? pageScroll(ctx) : panelScroll(ctx));

export const VOLL_STATES: readonly StateRow[] = [
  { view: 'tagesplan', state: 'V', title: 'voll: Ruhe', path: '/tagesplan', devices: ALL, steps: [{ ...rest, key: 'V1' }] },
  { view: 'fotos', state: 'V', title: 'voll: Ruhe', path: '/fotos', devices: ALL, steps: [{ ...rest, key: 'V1' }] },
  {
    view: 'wochenboard',
    state: 'V',
    title: 'voll: Ruhe; Termin und Aufgabe mit allen Feldern in den Details (rechts, das Kasterl bleibt frei)',
    path: '/',
    devices: ALL,
    panelSide: { board: 'right' },
    steps: [
      { ...rest, key: 'V1', title: 'Ruhe (aktuelle Woche: Zellen mit 8 und 30 Elementen)' },
      { key: 'V2', title: 'Termin mit allen Feldern', devices: WIDE, run: (ctx) => boardDetails(ctx, boardCard(ctx.page, FULL.item)), scroll: panelScroll },
      { key: 'V2t', title: 'Aufgabe mit allen Feldern', devices: WIDE, run: (ctx) => boardDetails(ctx, boardCard(ctx.page, FULL.task)), scroll: panelScroll },
    ],
  },
  {
    view: 'wochenboard',
    state: 'Vr',
    title: 'voll: Routine mit allen Feldern in den Details (links, die Routine steht in der letzten Spalte)',
    path: '/',
    devices: WIDE,
    missing: 'am Handy öffnet ein Kasterl die Details als eigene Seite (Zeilen „element“)',
    panelSide: { board: 'left' },
    steps: [{ key: 'V2r', title: 'Routine mit allen Feldern', run: (ctx) => boardDetails(ctx, routineCard(ctx.page, FULL.series)), scroll: panelScroll }],
  },
  {
    view: 'wochenboard',
    state: 'Vj',
    title: 'voll: Jahreswechsel KW 52, 53 und 1',
    path: '/',
    devices: WIDE,
    missing: 'das Handy-Board blättert wochenweise (der Wochentitel steht in der Kopfzeile)',
    // R14-GF15-B1 (Sammelrunde Los 1.0.1): the full profile's tall rows push KW 53 and KW 1 out of the picture below KW 52 at
    // 820t, 1180t, 1366t and 1024 – a second step puts KW 53 at the top (KW 52 cut above it, KW 1 below)
    steps: [
      { key: 'V1j', title: 'Jahreswechsel', run: (ctx) => toYearTurn(ctx) },
      { key: 'V1j53', title: 'Jahreswechsel, KW 53 oben', run: (ctx) => toYearTurn(ctx, 'W53') },
    ],
  },
  {
    view: 'kalender',
    state: 'V',
    title: 'voll: Ruhe (Zeitbereiche, Stunden); Detailkarte des Termins mit allen Feldern, ihr Menü, Details',
    path: '/calendar',
    devices: ALL,
    steps: [
      { ...rest, key: 'V1' },
      {
        // in the hour grid the full appointment stands as its own block (in its range it may sit under „+ n weitere“)
        key: 'V1s',
        title: 'Stunden',
        // r14-ka1 (requirement 5): on the phone through the menu „Ansicht“ (calendarHours)
        run: calendarHours,
      },
      // below 768 px a block opens the details as a page (the rows „element“): no detail card. r14-kl (N224 question 9, E4):
      // the card's „⋯“ is gone (überholt: the step „V2m“, its menu) – its ways stand as the sections „Wiederholen“ and „Aktionen“ at
      // the card's end: the card page by page to its end (V2k, V2ks2 …)
      {
        key: 'V2k',
        title: 'Detailkarte des Termins bis zu ihren Abschnitten',
        devices: WIDE,
        run: async (ctx) => press(ctx, await fullBlock(ctx.page)).then(() => settle(ctx.page)),
        scroll: (ctx) => ctx.page.locator(`${SCENE} [data-detailcard]`).first(),
      },
      {
        key: 'V2',
        title: 'Details des Termins',
        devices: WIDE,
        run: async (ctx) => {
          const card = ctx.page.locator(`${SCENE} [data-detailcard]`).first();
          if (!(await card.isVisible())) await press(ctx, await fullBlock(ctx.page));
          await press(ctx, card.getByRole('button', { name: 'Details', exact: true }));
          await detailsPanel(ctx.page).waitFor({ state: 'visible', timeout: WAIT });
          await settle(ctx.page);
        },
        scroll: panelScroll,
      },
    ],
  },
  // r14-mw (Auftrag runde14-1.0.2-teil-c Paket MW Abnahme (i), E25): the sheet „Verschieben nach“ of the full appointment (long names
  // of columns and ranges), its content page by page (the phone's sheet scrolls)
  {
    view: 'kalender',
    state: 'Vv',
    title: 'voll: Blatt „Verschieben nach“ des Termins mit allen Feldern',
    path: '/calendar',
    devices: ALL,
    steps: [
      {
        key: 'V4v',
        title: 'Blatt „Verschieben nach“',
        run: async (ctx) => moveSheet(ctx, await fullBlock(ctx.page)),
        after: closeMenu,
        scroll: (ctx) => ctx.page.getByRole('dialog', { name: 'Verschieben nach', exact: true }).locator('[data-scrollarea]').first(),
      },
    ],
  },
  {
    view: 'pinnwand',
    state: 'V',
    // an element card opens its title with the choice (a typed I would land in it) – the first card is the note with the long word
    title: 'voll: Ruhe; die Notiz mit dem langen Wort gewählt (Maus: Details mit I)',
    path: '/pinnwand',
    devices: ALL,
    steps: [
      { ...rest, key: 'V1' },
      { key: 'V2', title: 'Notiz mit dem langen Wort gewählt', run: pinboardDetails, scroll: panelScroll },
    ],
  },
  {
    view: 'dateien',
    state: 'V',
    title: 'voll: Liste mit langen Titeln; ein Dokument offen',
    path: '/dateien',
    devices: ALL,
    steps: [
      { ...rest, key: 'V1' },
      { key: 'V2', title: 'Dokument mit langem Titel offen', run: (ctx) => press(ctx, ctx.page.locator(`${SCENE} [data-library]`).getByText(FULL.docTitle).first()).then(() => settle(ctx.page)) },
    ],
  },
  { view: 'einstellungen', state: 'V', title: 'voll: Einstellungen (Spalten, Zeitbereiche mit langen Namen)', path: '/settings', devices: ALL, steps: [{ ...rest, key: 'V1', scroll: pageScroll }] },
  {
    view: 'element',
    state: 'V',
    title: 'voll: Details als Seite – Termin und Aufgabe mit allen Feldern',
    path: `/item/${FULL.item}`,
    ready: 'text=Kategorie',
    devices: ALL,
    steps: [
      { ...rest, key: 'V1', title: 'Termin mit allen Feldern', scroll: itemRouteScroll },
      {
        key: 'V1t',
        title: 'Aufgabe mit allen Feldern',
        run: async (ctx) => {
          await ctx.page.goto(`/item/${FULL.task}`);
          await ctx.page.locator('text=Kategorie').filter({ visible: true }).first().waitFor({ state: 'visible', timeout: 60_000 });
          await settle(ctx.page, 900);
        },
        scroll: itemRouteScroll,
      },
    ],
  },
];

/** The voll rows of a view the device has. */
export function vollRowsFor(view: ViewKey, device: Device): StateRow[] {
  return VOLL_STATES.filter((r) => r.view === view && r.devices.includes(device));
}

/** The rows of a view the device has (`sheet`: with the picture sheet's Z6). */
export function rowsFor(view: ViewKey, device: Device, sheet = false): StateRow[] {
  return STATES.filter((r) => r.view === view && r.devices.includes(device) && (sheet || !r.sheetOnly));
}

/** The rows a device lacks, with the reason (for the report). */
export function missingFor(view: ViewKey, device: Device): { state: string; reason: string }[] {
  return STATES.filter((r) => r.view === view && !r.devices.includes(device)).map((r) => ({ state: r.state, reason: r.missing ?? 'nicht vorhanden' }));
}
