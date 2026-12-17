// r12s/p12 (N025, N024 Spalten färben und
// umsortieren, N022 beim Verlassen, N038 point 4): the columns edit mode complete – an X with a confirmation instead
// of the eye (empty column: „Entfernen“/„Abbrechen“; with elements „wohin?“), the colour dot opens the palette, a head is dragged
// to reorder (mouse from 4 px, touch after holding 250 ms; Esc cancels), a hint top left instead of „WOCHE“, and entering or
// leaving the mode moves no head and no lane. Nachbesserung after Prüfung 1: the mode's name stands in the corner and the legend
// in the KW column covers no week label, also while scrolling (P12-B1); a lifted press let go without moving is a tap on the X,
// the dot or the name (P12-B2, tap rule D4).
// r12fs/fs4 (N056 point 8): the legend is gone – its cases check that no
// legend shows (also while scrolling and on the narrow board), the corner still names the mode; Tab reaches the compartments
// button under a head after its X (N056 point 6).
// r13-kb1 (KB1-E2, P12-B4 rest, V024): at the touch (820, 1024, 1180) the name no longer jumps 16 px when the mode
// begins or ends – measured per frame (rAF), it glides along BM-09; with the mouse (1440) it stays within 1 px; switching the mode
// renders the board no more than before (render counter with counter-check).

import type { Locator, Page } from '@playwright/test';

import { GLIDE_MS, scrollBackAt } from '../../src/core/layout/boardScroll';
import { fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, centerOf, expect, gotoReady, installRenderCounter, isTimingRun, readRenderCount, SEED_COLUMNS, startRenderCount, test, timingBound, TIMING_TWINS } from './fixtures';

// r13-gk3 (SPEZ N187 §3.3, R5-E3): the mode starts from the menu „Ansicht“ › „Spalten bearbeiten …“ and ends with „Fertig“ in
// the bar – `editButton` is „Fertig“ (there only while the mode runs), spaltenBearbeitenUmschalten does what its click did
const editButton = (page: Page) => fertigKnopf(page);
const head = (page: Page, name: string) => page.locator(`[data-tabscene="active"] [aria-label^="Spalte ${name},"]`);
const nameField = (page: Page, name: string) => page.getByRole('textbox', { name: `Spaltenname ${name}` });
const removeButton = (page: Page, name: string) => page.getByRole('button', { name: `Spalte „${name}“ entfernen` });
const colorDot = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^Farbe von „${name.replace(/[/]/g, '\\/')}“ ändern`) });
const dialog = (page: Page, name: string) => page.getByRole('alertdialog', { name: `Spalte „${name}“ entfernen?` });
/**
 * How much of the corner's „WOCHE“ shows: the opacity of the word and of everything around it, multiplied. Until r14-hw the fading
 * layer was the word's parent; since then the word stands in a button inside that layer (E43, L-78).
 */
const weekOpacity = (page: Page): Promise<number> =>
  page.getByText('WOCHE', { exact: true }).evaluate((el) => {
    let shown = 1;
    for (let e: Element | null = el; e; e = e.parentElement) shown *= Number(getComputedStyle(e).opacity);
    return shown;
  });

/** Column names in the order the edit mode shows them. */
const order = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('[data-tabscene="active"] [data-colinput]')].map((e) => e.value));

/** Left edge and width of every head and lane strip (r12s/p12 req. 7: equal before, in and after the mode). */
async function columnBoxes(page: Page): Promise<number[][]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-tabscene="active"] [data-colhead], [data-tabscene="active"] [data-boardlane]')].map((e) => {
      const r = e.getBoundingClientRect();
      return [r.left, r.width];
    }),
  );
}

function expectSameBoxes(a: number[][], b: number[][], label: string): void {
  expect(b.length, label).toBe(a.length);
  for (let i = 0; i < a.length; i++) {
    expect(Math.abs(b[i][0] - a[i][0]), `${label}: x of #${i}`).toBeLessThanOrEqual(1);
    expect(Math.abs(b[i][1] - a[i][1]), `${label}: width of #${i}`).toBeLessThanOrEqual(1);
  }
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Box of the glyphs of a text element (its range – the element itself may span its whole layer). */
async function glyphBox(locator: Locator): Promise<Box> {
  return locator.evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = r.getBoundingClientRect();
    return { x: b.left, y: b.top, width: b.width, height: b.height };
  });
}

/** r12fs/fs4 (N056 point 8): the legend of the KW column („Ziehen sortiert · X entfernt · Punkt färbt“) is gone. */
async function expectNoLegend(page: Page, label: string): Promise<void> {
  await expect(page.locator('[data-tabscene="active"] [data-edithint]'), `${label}: no legend`).toHaveCount(0);
  for (const line of ['Ziehen sortiert', 'X entfernt', 'Punkt färbt']) await expect(page.getByText(line, { exact: true }), `${label}: „${line}“`).toHaveCount(0);
}

/** Touch (CDP): a press without movement held `ms` at the centre of `locator`. */
async function holdStill(page: Page, locator: Locator, ms: number, point?: (box: { x: number; y: number; width: number; height: number }) => { x: number; y: number }): Promise<void> {
  const at = point ? point(await boxOf(locator)) : await centerOf(locator);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(ms);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/**
 * Renders of a switch into the mode and out of it at touch 1024 before r13-kb1 (Ist-Aufnahme on b24acf9: Board 0, rows and cards 0,
 * HeadCell 12, ColumnHeaderImpl 3; Nachweis r13-kb1).
 */
const BOARD_RENDERS_MODE_SWITCH = 0;
const ROWS_CARDS_RENDERS_MODE_SWITCH = 0;

/** One frame of recordNameStarts: its time and per head the name text's start and the glide's own time (null: nothing glides). */
interface NameFrame {
  t: number;
  heads: Record<string, [number, number | null]>;
}

/**
 * r13-kb1 (KB1-E2, P12-B4 rest, V024): per frame for `ms` from now, the start of every head's name text in px from
 * the head's left edge – outside the mode the glyphs of the name, in the mode the field's frame plus border and padding – and,
 * while the head's content glides, the glide's own time (Web Animations, `getAnimations`). A switch of the mode happens meanwhile.
 * The recording runs at least `ms` and on until readNameStarts has seen the glides end (L-42: no fixed window as a clock – under
 * load the switch through the menu took longer than the window, and the last frame caught the glide 1–2 px before its end).
 */
async function recordNameStarts(page: Page, ms: number): Promise<void> {
  await page.evaluate((span) => {
    const w = window as unknown as { __names: { t: number; heads: Record<string, [number, number | null]> }[]; __namesDone: boolean; __namesStop: boolean };
    w.__names = [];
    w.__namesDone = false;
    w.__namesStop = false;
    const scene = document.querySelector('[data-tabscene="active"]')!;
    const start = (h: Element): number => {
      const left = h.getBoundingClientRect().left;
      const input = h.querySelector<HTMLInputElement>('[data-colinput]');
      if (input) {
        const cs = getComputedStyle(input);
        return input.getBoundingClientRect().left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft) - left;
      }
      const name = (h.querySelector('[aria-label^="Spalte "]')?.getAttribute('aria-label') ?? '').replace(/, \d+ offen$/, '').replace(/^Spalte /, '');
      const leaf = [...h.querySelectorAll('*')].find((e) => e.childElementCount === 0 && e.textContent === name);
      if (!leaf) return Number.NaN;
      const r = document.createRange();
      r.selectNodeContents(leaf);
      return r.getBoundingClientRect().left - left;
    };
    const t0 = performance.now();
    const step = () => {
      const heads: Record<string, [number, number | null]> = {};
      for (const h of scene.querySelectorAll('[data-colhead]')) {
        const glide = h.getAnimations({ subtree: true }).find((a) => a.playState === 'running' || a.pending);
        const time = glide ? Number(glide.currentTime ?? 0) : null;
        heads[h.getAttribute('data-colhead')!] = [start(h), time];
      }
      w.__names.push({ t: performance.now() - t0, heads });
      if (performance.now() - t0 < span || !w.__namesStop) requestAnimationFrame(step);
      else w.__namesDone = true;
    };
    requestAnimationFrame(step);
  }, ms);
}

async function readNameStarts(page: Page): Promise<NameFrame[]> {
  // the glides of the switch end, two frames at rest follow, then the recording may stop (once its `ms` have passed)
  await headGlidesDone(page);
  await framesFor(page, 34);
  await page.evaluate(() => {
    (window as unknown as { __namesStop: boolean }).__namesStop = true;
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __namesDone: boolean }).__namesDone), { timeout: 5000 }).toBe(true);
  return page.evaluate(() => (window as unknown as { __names: NameFrame[] }).__names);
}

/** Waits `ms` in animation frames (L-42: no waitForTimeout as a clock). */
const framesFor = (page: Page, ms: number) =>
  page.evaluate(
    (span) =>
      new Promise<void>((resolve) => {
        const t0 = performance.now();
        const f = () => (performance.now() - t0 >= span ? resolve() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    ms,
  );

/** Waits until every glide of the heads' content has ended (Web Animations, r13-kb1); none running = at once. */
const headGlidesDone = (page: Page) =>
  page.evaluate(async () => {
    const glides = [...document.querySelectorAll('[data-colhead]')].flatMap((h) => h.getAnimations({ subtree: true }));
    await Promise.all(glides.map((a) => a.finished.catch(() => undefined)));
  });

interface NameGlide {
  /** Text start in the first and the last frame. */
  before: number;
  after: number;
  /** Largest change from one frame to the next without a glide running (a jump, KB1-E2: > 2 px). */
  jump: number;
  /** Largest distance from the BM-09 curve while gliding (px). */
  off: number;
  /** Frames that glided. */
  glided: number;
}

/** Per head: how the name's start went through a switch of the mode (KB1-E2 measures). */
function nameGlides(frames: readonly NameFrame[]): Record<string, NameGlide> {
  const out: Record<string, NameGlide> = {};
  for (const id of Object.keys(frames[0].heads)) {
    const xs = frames.map((f) => f.heads[id]);
    const before = xs[0][0];
    const after = xs[xs.length - 1][0];
    let jump = 0;
    let off = 0;
    let glided = 0;
    for (let i = 1; i < xs.length; i++) {
      const [x, g] = xs[i];
      if (g === null && xs[i - 1][1] === null) jump = Math.max(jump, Math.abs(x - xs[i - 1][0]));
      if (g !== null) {
        glided += 1;
        off = Math.max(off, Math.abs(x - scrollBackAt(before, after, g, GLIDE_MS)));
      }
    }
    out[id] = { before, after, jump: Math.round(jump * 10) / 10, off: Math.round(off * 10) / 10, glided };
  }
  return out;
}

/**
 * KB1-E2 at one size: into the mode and out of it, every head's name either stays (≤ `still` px from frame to frame) or glides
 * along the BM-09 curve (≤ 2 px off in each frame); no jump of more than 2 px without a glide; the end of one switch is the start
 * of the other (± 1 px). Logs the measures (Nachweis r13-kb1).
 */
async function expectNameWithoutJump(page: Page, label: string, tap: boolean, still = 2, url = '/'): Promise<void> {
  await gotoReady(page, url);
  const runs: Record<string, Record<string, NameGlide>> = {};
  for (const step of ['in', 'out'] as const) {
    await recordNameStarts(page, 700);
    await framesFor(page, 50);
    // tap or click: the helper presses as the project's pointer does (r13-gk3: on through the menu, off with „Fertig“)
    void tap;
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveCount(step === 'in' ? 1 : 0);
    // pictures for the Nachweis on demand (KB1_BILDER=<folder>): the first two heads 60 ms into the glide (held there for the
    // picture) and at rest
    const dir = process.env.KB1_BILDER;
    const shot = async (suffix: string) => {
      const a = await boxOf(head(page, SEED_COLUMNS[0]));
      const b = await boxOf(head(page, SEED_COLUMNS[1]));
      const x = Math.max(0, a.x - 60);
      await page.screenshot({ path: `${dir}/${label.replace(/\s+/g, '-')}-${step}${suffix}.png`, clip: { x, y: Math.max(0, a.y - 12), width: b.x + b.width + 24 - x, height: a.height + 64 } });
    };
    if (dir) {
      const held = await page.evaluate(() => {
        const all = document.getAnimations().filter((a) => a.playState === 'running' || a.pending);
        for (const a of all) {
          a.pause();
          a.currentTime = 60;
        }
        return all.length;
      });
      if (held > 0) {
        await shot('-60ms');
        await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
      }
    }
    runs[step] = nameGlides(await readNameStarts(page));
    if (dir) await shot('');
  }
  console.log(`[r13-kb1] ${label}: ${JSON.stringify(runs)}`);
  for (const id of Object.keys(runs.in)) {
    for (const step of ['in', 'out'] as const) {
      const r = runs[step][id];
      expect(r.jump, `${label} ${step} ${id}: no jump (${JSON.stringify(r)})`).toBeLessThanOrEqual(r.glided > 0 ? 2 : still);
      expect(r.off, `${label} ${step} ${id}: on the BM-09 curve`).toBeLessThanOrEqual(2);
    }
    expect(Math.abs(runs.in[id].after - runs.out[id].before), `${label} ${id}: end of „in“ = start of „out“`).toBeLessThanOrEqual(1);
    expect(Math.abs(runs.out[id].after - runs.in[id].before), `${label} ${id}: back where it stood`).toBeLessThanOrEqual(1);
  }
}

/**
 * r13-kb1 Nachbesserung (R13-KB1-B1): eight columns – the board scrolls sideways, so switching the mode re-keys every head's
 * content (its touch action) and remounts it; the name must glide all the same (before the fix it jumped 16 px, the first head
 * 28 to 36 px, with no frame gliding).
 */
const SIDEWAYS_URL = '/?seed=42&cols=8&perCell=3';

async function expectSidewaysNameWithoutJump(page: Page, label: string): Promise<void> {
  await expectNameWithoutJump(page, label, true, 2, SIDEWAYS_URL);
  // the case only counts while the board really scrolls sideways: the last head ends beyond the window
  const heads = page.locator('[data-tabscene="active"] [data-colhead]');
  await expect(heads).toHaveCount(8);
  const last = await boxOf(heads.last());
  expect(last.x + last.width, `${label}: the board scrolls sideways`).toBeGreaterThan(page.viewportSize()!.width);
}

/** Number of open elements a head shows (outside the mode: „Spalte <Name>, <n> offen“). */
async function openCount(page: Page, name: string): Promise<number> {
  const label = (await head(page, name).getAttribute('aria-label')) ?? '';
  return Number(/, (\d+) offen$/.exec(label)?.[1] ?? NaN);
}

test.describe('r12s/p12 edit mode, mouse 1440', { tag: ['@desktop', '@spalten'] }, () => {
  test('every head reads colour dot, name field and X – no eye; the corner names the mode instead of „WOCHE“, no legend (r12fs/fs4)', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.getByText('WOCHE', { exact: true })).toBeVisible();
    await spaltenBearbeitenUmschalten(page);
    for (const name of SEED_COLUMNS) {
      await expect(removeButton(page, name)).toBeVisible();
      await expect(colorDot(page, name)).toBeVisible();
      await expect(nameField(page, name)).toBeVisible();
    }
    await expect(page.getByRole('button', { name: /^Spalte .+ ausblenden$/ }), 'no eye in the mode').toHaveCount(0);
    // P12-B1: „Spalten bearbeiten“ in the corner where „WOCHE“ stood (cross-fade, opacity only), left of the first „+“ field
    const title = page.getByText('Spalten bearbeiten', { exact: true });
    await expect(title).toBeVisible();
    await expect.poll(() => weekOpacity(page)).toBe(0);
    const t = await glyphBox(title);
    const first = await boxOf(head(page, SEED_COLUMNS[0]));
    const firstSlot = await boxOf(page.getByRole('button', { name: `Spalte einfügen vor ${SEED_COLUMNS[0]}` }));
    expect(t.y, 'in the corner beside the heads').toBeGreaterThanOrEqual(first.y);
    expect(t.y + t.height, 'in the corner beside the heads').toBeLessThanOrEqual(first.y + first.height);
    expect(t.x + t.width, 'left of the first „+“ field, with air').toBeLessThanOrEqual(firstSlot.x - 4);
    // r12fs/fs4 (N056 point 8): no legend in the KW column any more
    await expectNoLegend(page, 'at rest');
    // Tab order in a head: dot → name → X → its „Fächer“ button (r12fs/fs4) → next dot (the shortcut sheet says so)
    await nameField(page, SEED_COLUMNS[0]).click();
    await page.keyboard.press('Tab');
    await expect(removeButton(page, SEED_COLUMNS[0])).toBeFocused();
    await page.keyboard.press('Tab');
    // r13-fk1 (FK1-E1): the two halves of the row – „Fächer“, then „Kategorien“ (before: one button „Fächer und Kategorien“)
    await expect(page.getByRole('button', { name: `Fächer von „${SEED_COLUMNS[0]}“ bearbeiten`, exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: `Kategorien von „${SEED_COLUMNS[0]}“ bearbeiten`, exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(colorDot(page, SEED_COLUMNS[1])).toBeFocused();
    await spaltenBearbeitenUmschalten(page);
    await expect.poll(() => weekOpacity(page)).toBe(1);
    // the mode's name faded out (opacity only) and hidden from assistive tech
    const layer = page.getByText('Spalten bearbeiten', { exact: true }).locator('..');
    await expect.poll(() => layer.evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(0);
    await expect(layer).toHaveAttribute('aria-hidden', 'true');
  });

  test('scrolling in the mode: no legend comes up between the week labels (r12fs/fs4, N056 point 8; until then P12-B1 let it make way)', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await page.mouse.move(720, 500);
    for (const dy of [300, 300, -900]) {
      await page.mouse.wheel(0, dy);
      await page.waitForTimeout(300);
      await expectNoLegend(page, `scrolled ${dy}`);
    }
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
  });

  test('a press that lifts and wobbles less than 10 px is a click (D4): the X asks, the dot opens the palette, the name takes the cursor', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    const wobble = async (loc: Locator) => {
      const at = await centerOf(loc);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      // 6 px: the mouse lifts the head from 4 px on – still a click by the tap rule
      for (let i = 1; i <= 6; i++) {
        await page.mouse.move(at.x + i, at.y);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
    };
    await wobble(removeButton(page, 'Sport'));
    await expect(dialog(page, 'Sport')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page, 'Sport')).toHaveCount(0);
    await page.waitForTimeout(300);
    await wobble(colorDot(page, 'Sport'));
    await expect(page.getByRole('radiogroup', { name: 'Farbe von „Sport“' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await wobble(nameField(page, 'Sport'));
    await expect(nameField(page, 'Sport')).toBeFocused();
    expect(await nameField(page, 'Sport').evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).value.length])).toEqual([5, 5]);
    expect(await order(page), 'nothing moved').toEqual([...SEED_COLUMNS]);
    await expect(page.getByRole('alert'), 'no move, no toast').toHaveCount(0);
  });

  test('X on an empty column: „Abbrechen“ keeps it, „Entfernen“ removes it, the toast brings it back at its place', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.getByRole('button', { name: 'Spalte einfügen vor Medizin' }).click();
    await expect(nameField(page, 'Neue Spalte')).toBeFocused();
    await page.keyboard.type('Leer');
    await page.keyboard.press('Enter');
    expect(await order(page)).toEqual([SEED_COLUMNS[0], 'Leer', ...SEED_COLUMNS.slice(1)]);
    await removeButton(page, 'Leer').click();
    const d = dialog(page, 'Leer');
    await expect(d).toBeVisible();
    await expect(d.getByText('Die Spalte ist leer.', { exact: true })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Abbrechen' }), 'the safe choice has the focus').toBeFocused();
    // P12-B6: Tab cycles inside the dialog – never onto the layer beside it (it was a tab stop „Rückfrage schließen“)
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="alertdialog"]')), `Tab ${i + 1} stays in the dialog`).toBe(true);
    }
    await d.getByRole('button', { name: 'Abbrechen' }).click();
    await expect(d).toHaveCount(0);
    expect(await order(page)).toContain('Leer');
    await expect(editButton(page), 'the mode stays').toHaveAccessibleName('Fertig');
    await removeButton(page, 'Leer').click();
    await dialog(page, 'Leer').getByRole('button', { name: 'Entfernen' }).click();
    await expect(page.getByRole('alert')).toContainText('Spalte gelöscht');
    expect(await order(page)).toEqual([...SEED_COLUMNS]);
    await page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => order(page)).toEqual([SEED_COLUMNS[0], 'Leer', ...SEED_COLUMNS.slice(1)]);
    await expect(editButton(page), 'undo in the toast keeps the mode').toHaveAccessibleName('Fertig');
  });

  test('X on a column with elements asks „wohin?“: moving them keeps them, undo restores column, place and elements', async ({ page }) => {
    await gotoReady(page, '/');
    const [medizin, sport] = [await openCount(page, 'Medizin'), await openCount(page, 'Sport')];
    await spaltenBearbeitenUmschalten(page);
    await removeButton(page, 'Medizin').click();
    const d = dialog(page, 'Medizin');
    await expect(d.getByText(/^\d+ Elemente — wohin\?$/)).toBeVisible();
    for (const target of ['Interessen/Projekte', 'Sport', 'Freunde und Unternehmungen']) await expect(d.getByRole('button', { name: `→ ${target}` })).toBeVisible();
    await expect(d.getByRole('button', { name: 'mit löschen' })).toBeVisible();
    await d.getByRole('button', { name: '→ Sport' }).click();
    await expect(page.getByRole('alert')).toContainText('Spalte gelöscht');
    expect(await order(page)).toEqual(['Interessen/Projekte', 'Sport', 'Freunde und Unternehmungen']);
    await spaltenBearbeitenUmschalten(page);
    expect(await openCount(page, 'Sport')).toBe(medizin + sport);
    await page.keyboard.press('Control+z');
    await expect(head(page, 'Medizin')).toBeVisible();
    expect(await openCount(page, 'Medizin')).toBe(medizin);
    expect(await openCount(page, 'Sport')).toBe(sport);
    const xs = await Promise.all(SEED_COLUMNS.map(async (n) => (await boxOf(head(page, n))).x));
    expect(xs, 'Medizin back at its place').toEqual([...xs].sort((a, b) => a - b));
  });

  test('„mit löschen“ removes the elements too; undo brings them back. Esc closes the confirmation, not the mode', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = await openCount(page, 'Sport');
    await spaltenBearbeitenUmschalten(page);
    await removeButton(page, 'Sport').click();
    await expect(dialog(page, 'Sport')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page, 'Sport')).toHaveCount(0);
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    await expect(removeButton(page, 'Sport'), 'the focus is back on the X').toBeFocused();
    await removeButton(page, 'Sport').click();
    await dialog(page, 'Sport').getByRole('button', { name: 'mit löschen' }).click();
    await expect(head(page, 'Sport')).toHaveCount(0);
    await page.keyboard.press('Control+z');
    await expect(head(page, 'Sport')).toBeVisible();
    await spaltenBearbeitenUmschalten(page);
    expect(await openCount(page, 'Sport')).toBe(sport);
  });

  test('the last column cannot be removed: a lock instead of the X tells why', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    for (const name of SEED_COLUMNS.slice(1)) {
      await removeButton(page, name).click();
      await dialog(page, name).getByRole('button', { name: 'mit löschen' }).click();
      await expect(head(page, name)).toHaveCount(0);
    }
    await expect(removeButton(page, SEED_COLUMNS[0])).toHaveCount(0);
    const lock = page.getByRole('button', { name: `Spalte „${SEED_COLUMNS[0]}“ ist die letzte und bleibt` });
    await expect(lock).toBeVisible();
    await lock.click();
    await expect(page.getByRole('alert')).toContainText('Die letzte sichtbare Spalte bleibt');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('the colour dot opens the palette of the eight colours; a pick recolours with undo; keyboard works', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await colorDot(page, 'Sport').click();
    const palette = page.getByRole('radiogroup', { name: 'Farbe von „Sport“' });
    await expect(palette).toBeVisible();
    await expect(palette.getByRole('radio')).toHaveCount(8);
    await expect(palette.getByRole('radio', { name: 'Grün' })).toHaveAttribute('aria-checked', 'true');
    await expect(palette.getByRole('radio', { name: 'Grün' }), 'the current colour has the focus').toBeFocused();
    // the palette's swatches are 4 × 2: Blau Rot Violett Grün / Petrol Pink Indigo Oliv
    const [blue, green, petrol] = [await boxOf(palette.getByRole('radio', { name: 'Blau' })), await boxOf(palette.getByRole('radio', { name: 'Grün' })), await boxOf(palette.getByRole('radio', { name: 'Petrol' }))];
    expect(Math.abs(green.y - blue.y), 'Grün in the first row').toBeLessThanOrEqual(1);
    expect(petrol.y, 'Petrol in the second row').toBeGreaterThan(blue.y + 10);
    await palette.getByRole('radio', { name: 'Petrol' }).click();
    await expect(palette).toHaveCount(0);
    await expect(colorDot(page, 'Sport')).toHaveAccessibleName(/jetzt Petrol$/);
    await expect(page.getByRole('alert')).toContainText('Spaltenfarbe geändert');
    await page.keyboard.press('Control+z');
    await expect(colorDot(page, 'Sport')).toHaveAccessibleName(/jetzt Grün$/);
    // keyboard: arrows move, Enter picks, Esc closes
    await colorDot(page, 'Sport').click();
    await page.keyboard.press('ArrowRight');
    await expect(palette.getByRole('radio', { name: 'Petrol' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(palette.getByRole('radio', { name: 'Petrol' }), 'last row: stays').toBeFocused();
    await page.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
  });

  test('drag a head two places: the others move aside without a render per frame, the drop sets the order, undo restores', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'HeadCell', 'ColumnHeaderImpl']);
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    const before = await Promise.all(SEED_COLUMNS.map(async (n) => (await boxOf(head(page, n))).x));
    const step = before[1] - before[0];
    const from = await centerOf(head(page, 'Medizin'));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(from.x + 2 * i, from.y);
    await page.waitForTimeout(100);
    await startRenderCount(page);
    for (let i = 1; i <= 30; i++) {
      await page.mouse.move(from.x + 8 + ((2 * step - 8) * i) / 30, from.y + 1);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(400);
    const during = await readRenderCount(page);
    expect(during.Board + during.WeekRowImpl + during.CardImpl + during.HeadCell + during.ColumnHeaderImpl, `no render while moving: ${JSON.stringify(during)}`).toBe(0);
    // Sport and Freunde moved one place to the left, Medizin follows the hand
    expect(Math.abs((await boxOf(head(page, 'Sport'))).x - before[1])).toBeLessThanOrEqual(1);
    expect(Math.abs((await boxOf(head(page, 'Freunde und Unternehmungen'))).x - before[2])).toBeLessThanOrEqual(1);
    expect((await boxOf(head(page, 'Medizin'))).x).toBeGreaterThan(before[2]);
    await page.mouse.up();
    await expect(page.getByRole('alert')).toContainText('Spalte verschoben');
    expect(await order(page)).toEqual(['Interessen/Projekte', 'Sport', 'Freunde und Unternehmungen', 'Medizin']);
    // landed exactly in the last slot, the lanes with it
    expect(Math.abs((await boxOf(head(page, 'Medizin'))).x - before[3])).toBeLessThanOrEqual(1);
    await page.keyboard.press('Control+z');
    await expect.poll(() => order(page)).toEqual([...SEED_COLUMNS]);
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
  });

  for (const twin of TIMING_TWINS) test(twin.title('undo of a move: every column glides back from where it stood, its cards and fields with it – no jump in any frame'), twin.details(), async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    const from = await centerOf(head(page, 'Medizin'));
    const step = (await boxOf(head(page, 'Sport'))).x - (await boxOf(head(page, 'Medizin'))).x;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 30; i++) {
      await page.mouse.move(from.x + (2 * step * i) / 30, from.y + 1);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual(['Interessen/Projekte', 'Sport', 'Freunde und Unternehmungen', 'Medizin']);
    await page.waitForTimeout(800);
    // per frame from the undo on: each head, the „+ Element“ field and the first card of its column in KW 41
    await page.evaluate(() => {
      const w = window as unknown as { __frames: Record<string, number[]>[]; __frameAt: number[] };
      w.__frames = [];
      w.__frameAt = [];
      const scene = document.querySelector('[data-tabscene="active"]')!;
      const t0 = performance.now();
      const step = () => {
        const row = scene.querySelector('[data-boardweek="2026-W41"]');
        const frame: Record<string, number[]> = {};
        for (const h of scene.querySelectorAll('[data-colhead]')) {
          const id = h.getAttribute('data-colhead')!;
          const zone = row?.querySelector(`[data-deletezone="2026-W41/${id}"]`);
          const card = row && [...row.querySelectorAll('[data-itemid][data-inline="1"]')].find((c) => c.getAttribute('data-itemid')!.includes(`-${id}-`));
          frame[id] = [h.getBoundingClientRect().left, zone?.getBoundingClientRect().left ?? NaN, card?.getBoundingClientRect().left ?? NaN];
        }
        w.__frames.push(frame);
        w.__frameAt.push(performance.now());
        if (performance.now() - t0 < 600) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(900);
    const { frames, frameAt } = await page.evaluate(() => {
      const w = window as unknown as { __frames: Record<string, number[]>[]; __frameAt: number[] };
      return { frames: w.__frames, frameAt: w.__frameAt };
    });
    expect(await order(page)).toEqual([...SEED_COLUMNS]);
    expect(frames.length).toBeGreaterThan(timingBound(20, 2));
    // „no jump“ (Nacharbeit Los 1.0.2-C, the rule of fixtures.ts: time- and load-dependent bounds only in the @timing twin): every
    // run – each head moves one way only, from where it stood to its place (a column shown at its place and back, or a glide that
    // turns, is caught at any load); the @timing twin also – a frame moves it at most 0.4 of a column step (in the suite's load a
    // frame of 14–21 ms showed col-2 172–198 px on, about two of the glide's steps, while col-3 and col-4 stayed under the bound)
    for (let f = 0; f < frames.length; f++) {
      for (const [h, zone, card] of Object.values(frames[f])) {
        // the column moves as one: field and card keep their place relative to the head (8 px inside the cell)
        if (!Number.isNaN(zone)) expect(Math.abs(zone - h - 8), `frame ${f}: field with its head`).toBeLessThanOrEqual(2);
        if (!Number.isNaN(card)) expect(Math.abs(card - h - 8), `frame ${f}: card with its head`).toBeLessThanOrEqual(2);
      }
      if (f > 0 && isTimingRun()) for (const id of Object.keys(frames[f])) expect(Math.abs(frames[f][id][0] - frames[f - 1][id][0]), `frame ${f} (${Math.round(frameAt[f] - frameAt[f - 1])} ms), ${id}: no jump`).toBeLessThanOrEqual(step * 0.4);
    }
    for (const id of Object.keys(frames[0])) {
      const xs = frames.map((fr) => fr[id][0]);
      const way = Math.sign(Math.round(xs[xs.length - 1] - xs[0]));
      for (let f = 1; f < xs.length; f++) {
        if (way === 0) expect(Math.abs(xs[f] - xs[0]), `frame ${f}, ${id}: stays`).toBeLessThanOrEqual(0.5);
        // against its way at most the glide's settle at its place (measured below 1 px)
        else expect(way * (xs[f] - xs[f - 1]), `frame ${f}, ${id}: one way only (${xs.map(Math.round).join(' ')})`).toBeGreaterThanOrEqual(-2);
      }
    }
  });

  test('the name field is a handle too: a click puts the cursor in, a pull moves the column', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    const field = nameField(page, 'Sport');
    await field.click();
    await expect(field).toBeFocused();
    expect(await field.evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).value.length])).toEqual([5, 5]);
    await page.keyboard.press('Escape'); // leaves the field, the mode stays
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    const from = await centerOf(nameField(page, 'Interessen/Projekte'));
    const step = (await boxOf(head(page, 'Medizin'))).x - (await boxOf(head(page, 'Interessen/Projekte'))).x;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(from.x + (step * 1.1 * i) / 24, from.y);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual(['Medizin', 'Interessen/Projekte', 'Sport', 'Freunde und Unternehmungen']);
    await expect(nameField(page, 'Interessen/Projekte'), 'the pull did not focus the field').not.toBeFocused();
    // a focused field is an ordinary field: a pull inside it selects text and moves nothing …
    await nameField(page, 'Sport').click();
    await page.waitForTimeout(400);
    const inField = await boxOf(nameField(page, 'Sport'));
    await page.mouse.move(inField.x + inField.width - 6, inField.y + inField.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(inField.x + inField.width - 6 - 8 * i, inField.y + inField.height / 2);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await page.waitForTimeout(500);
    expect(await order(page), 'no move from inside the focused field').toEqual(['Medizin', 'Interessen/Projekte', 'Sport', 'Freunde und Unternehmungen']);
    await expect(nameField(page, 'Sport')).toBeFocused();
    // … and right after it the same head still drags by its colour dot
    const dot = await centerOf(colorDot(page, 'Sport'));
    await page.mouse.move(dot.x, dot.y);
    await page.mouse.down();
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(dot.x + (step * 1.1 * i) / 24, dot.y);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
    await expect.poll(() => order(page)).toEqual(['Medizin', 'Interessen/Projekte', 'Freunde und Unternehmungen', 'Sport']);
    await expect(page.getByRole('radiogroup'), 'the drag opened no palette').toHaveCount(0);
  });

  test('Esc during the drag cancels: every head back at its place, the order and the mode unchanged', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    const before = await columnBoxes(page);
    const from = await centerOf(head(page, 'Interessen/Projekte'));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(from.x + 25 * i, from.y);
      await page.waitForTimeout(16);
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(await order(page)).toEqual([...SEED_COLUMNS]);
    expectSameBoxes(before, await columnBoxes(page), 'after Esc');
    await expect(editButton(page), 'Esc cancelled the drag only').toHaveAccessibleName('Fertig');
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('entering and leaving the mode moves no head and no lane („Fertig“ and Esc)', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await columnBoxes(page);
    expect(before.length).toBe(2 * SEED_COLUMNS.length);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    expectSameBoxes(before, await columnBoxes(page), 'in the mode');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    expectSameBoxes(before, await columnBoxes(page), 'after „Fertig“');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await expect(editButton(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expectSameBoxes(before, await columnBoxes(page), 'after Esc');
  });

  test('r13-kb1 (KB1-E2): with the mouse the name stays in place through „Bearbeiten“ and „Fertig“ – at most 1 px, nothing glides', async ({ page }) => {
    await expectNameWithoutJump(page, 'mouse 1440', false, 1);
  });
});

test.describe('r12s/p12 edit mode, touch 1024', { tag: ['@tablet', '@spalten'] }, () => {
  test('r13-kb1 (KB1-E2, P12-B4): entering and leaving the mode, the name never jumps – it glides along BM-09 to its place', async ({ page }) => {
    await expectNameWithoutJump(page, 'touch 1024', true);
  });

  test('r13-kb1 (R13-KB1-B1): eight columns, the board scrolls sideways – the name still glides in and out, no jump', async ({ page }) => {
    await expectSidewaysNameWithoutJump(page, 'touch 1024, 8 columns');
  });

  test('r13-kb1: switching the mode renders the board no more than before; the heads do render (counter-check)', async ({ page }) => {
    await installRenderCounter(page, ['Board', 'WeekRowImpl', 'CardImpl', 'HeadCell', 'ColumnHeaderImpl']);
    await gotoReady(page, '/');
    await startRenderCount(page);
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    await framesFor(page, 400);
    await spaltenBearbeitenUmschalten(page);
    await expect(editButton(page)).toHaveCount(0);
    await framesFor(page, 400);
    const n = await readRenderCount(page);
    console.log(`[r13-kb1] renders in and out of the mode: ${JSON.stringify(n)}`);
    expect(n.HeadCell, 'counter-check: the heads render').toBeGreaterThan(0);
    expect(n.Board, 'the board: no more than before r13-kb1').toBeLessThanOrEqual(BOARD_RENDERS_MODE_SWITCH);
    expect(n.WeekRowImpl + n.CardImpl, 'rows and cards: no more than before r13-kb1').toBeLessThanOrEqual(ROWS_CARDS_RENDERS_MODE_SWITCH);
  });

  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  test('hold 300 ms on a head and drag: the column moves two places; undo restores; touch targets 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    // r13-kb1: the heads' content glides into place – measure the targets at rest; mid-glide the fractional translate gave the
    // 44-px X a box of 43.99997 px (abschluss run of the Nachbesserung, 1 of 3)
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
    await headGlidesDone(page);
    for (const loc of [colorDot(page, 'Medizin'), removeButton(page, 'Medizin'), page.getByRole('button', { name: 'Spalte am Ende einfügen' })]) {
      const b = await boxOf(loc);
      expect(Math.min(b.width, b.height), String(loc)).toBeGreaterThanOrEqual(44);
    }
    const before = await Promise.all(SEED_COLUMNS.map(async (n) => (await boxOf(head(page, n))).x));
    const step = before[1] - before[0];
    const from = await centerOf(head(page, 'Medizin'));
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      await page.waitForTimeout(320);
      for (let i = 1; i <= 30; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (2 * step * i) / 30, y: from.y + 1, id: 1 }] });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(150);
      expect(Math.abs((await boxOf(head(page, 'Sport'))).x - before[1]), 'Sport moved aside').toBeLessThanOrEqual(1);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expect(page.getByRole('alert')).toContainText('Spalte verschoben');
    expect(await order(page)).toEqual(['Interessen/Projekte', 'Sport', 'Freunde und Unternehmungen', 'Medizin']);
    await page.getByRole('alert').getByRole('button', { name: 'Rückgängig' }).tap();
    await expect.poll(() => order(page)).toEqual([...SEED_COLUMNS]);
  });

  test('a calm press held 400 ms and let go without moving is a tap (D4, P12-B2): X asks, dot opens the palette, name takes the cursor', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    // the X: held past the 250 ms that lift the column, let go on the spot
    await holdStill(page, removeButton(page, 'Sport'), 400);
    await expect(dialog(page, 'Sport')).toBeVisible();
    await expect(dialog(page, 'Sport'), 'opened once, it stays').toHaveCount(1);
    await page.waitForTimeout(400);
    await expect(dialog(page, 'Sport')).toBeVisible();
    await dialog(page, 'Sport').getByRole('button', { name: 'Abbrechen' }).tap();
    await expect(dialog(page, 'Sport')).toHaveCount(0);
    await page.waitForTimeout(300);
    await holdStill(page, colorDot(page, 'Sport'), 400);
    await expect(page.getByRole('radiogroup', { name: 'Farbe von „Sport“' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('radiogroup')).toHaveCount(0);
    await page.waitForTimeout(300);
    // pressed near the start of a longer name: the cursor still goes to the end, as after a short tap (P12-B8 – the browser's
    // compatibility mousedown after the long press put it under the finger). The press lands 4 px right of the dot's 44-px hit
    // area, which lies over the field's first pixels (P12-B3) – there the name's third letter stands, not its end
    const dot = (await colorDot(page, 'Medizin').boundingBox())!;
    await holdStill(page, nameField(page, 'Medizin'), 400, (b) => ({ x: dot.x + dot.width + 4, y: b.y + b.height / 2 }));
    await expect(nameField(page, 'Medizin')).toBeFocused();
    await page.waitForTimeout(150);
    expect(await nameField(page, 'Medizin').evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).value.length]), 'cursor at the end').toEqual([7, 7]);
    expect(await order(page), 'nothing moved').toEqual([...SEED_COLUMNS]);
    await expect(page.getByRole('alert'), 'no move, no toast').toHaveCount(0);
    await expect(editButton(page)).toHaveAccessibleName('Fertig');
  });

  test('holding on the strip below the name field’s frame and letting go: the field’s own target, nothing else (r12fs/fs4, R14-GF3S-B1); the corner names the mode, no legend', async ({ page }) => {
    // since r14-gl3 part E (DS-1) the „Fächer“ button begins right below the field: the topmost element at the hold is the field's
    // input, but Chrome's touch adjustment sends the touch to that button 3.5 px below (its dialog opens) – iPad Safari does not
    test.fixme(true, 'Handtest H-212: Chrome-Touch-Anpassung leitet das Halten im Namensfeld auf den Knopf „Fächer“ darunter um (DS-1)');
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    // the strip of the head below the field's visible 30-px frame: until the Sammelrunde Los 1.0.2-A free head space; since
    // R14-GF3S-B1 (touch targets ≥ 44 px) the field's input fills the head's height at the touch – a hold let go there focuses the
    // field like a hold on its frame (the cursor at the end), and still nothing else: no palette, no question, no move
    const field = await boxOf(nameField(page, 'Medizin'));
    expect(field.height, 'the field a whole 44-px target at the touch').toBeGreaterThanOrEqual(44);
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: field.x + field.width / 2, y: field.y + field.height / 2 + 18, id: 1 }] });
      await page.waitForTimeout(400);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await page.waitForTimeout(400);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(page.getByRole('radiogroup')).toHaveCount(0);
    await expect(nameField(page, 'Medizin')).toBeFocused();
    expect(await order(page)).toEqual([...SEED_COLUMNS]);
    // P12-B1 at the touch: the name in the corner left of the 44-px „+“ field, KW 41 free
    const t = await glyphBox(page.getByText('Spalten bearbeiten', { exact: true }));
    const firstSlot = await boxOf(page.getByRole('button', { name: `Spalte einfügen vor ${SEED_COLUMNS[0]}` }));
    expect(t.x + t.width, 'left of the first „+“ field, with air').toBeLessThanOrEqual(firstSlot.x - 4);
    await expectNoLegend(page, 'touch 1024 at rest');
  });

  test('a quick tap on a name field focuses it; a tap on the dot opens the palette – no drag', { tag: '@smoke' }, async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await nameField(page, 'Sport').tap();
    await expect(nameField(page, 'Sport')).toBeFocused();
    await colorDot(page, 'Medizin').tap();
    await expect(page.getByRole('radiogroup', { name: 'Farbe von „Medizin“' })).toBeVisible();
    expect(await order(page)).toEqual([...SEED_COLUMNS]);
  });

  test('entering and leaving the mode moves no head and no lane (no reserve at the right edge any more)', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await columnBoxes(page);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    expectSameBoxes(before, await columnBoxes(page), 'in the mode');
    const end = await boxOf(page.getByRole('button', { name: 'Spalte am Ende einfügen' }));
    expect(end.x + end.width, '„+ am Ende“ inside the window').toBeLessThanOrEqual(1024);
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    expectSameBoxes(before, await columnBoxes(page), 'after „Fertig“');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await expect(editButton(page)).toHaveCount(0);
    await page.waitForTimeout(400);
    expectSameBoxes(before, await columnBoxes(page), 'after Esc');
  });
});

test.describe('r12s/p12 edit mode, iPad portrait 820', { tag: ['@ipad', '@spalten'] }, () => {
  // r13-fk1 (FK1-E1): the row holds „Fächer“ and „Kategorien“; „KATEGORIEN“ does not fit the narrow KW column, so the two symbols of
  // the halves name it there (before: „FÄCHER“ in letters)
  test('narrow board: the corner beside the first „+“ field stays empty, no legend; the compartments row is named by the symbols of „Fächer“ and „Kategorien“ inside the 56-px KW column (r12fs/fs4, r13-fk1)', async ({ page }) => {
    await gotoReady(page, '/');
    await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(400);
    await expect(page.getByText('Spalten bearbeiten', { exact: true }), 'no room for the name in the 36-px corner').toHaveCount(0);
    await expect.poll(() => weekOpacity(page)).toBe(0);
    await expectNoLegend(page, 'iPad portrait at rest');
    // the row's name: its symbols inside the KW column, left of the first lane
    const label = page.locator('[data-tabscene="active"] [data-slotsrowlabel]');
    await expect(label.locator('svg')).toHaveCount(2);
    await expect(label).toHaveText('·');
    const g = await label.evaluate((el) => {
      const rs = [...el.querySelectorAll('svg')].map((s) => s.getBoundingClientRect());
      const x = Math.min(...rs.map((r) => r.left));
      return { x, width: Math.max(...rs.map((r) => r.right)) - x };
    });
    const first = await boxOf(head(page, SEED_COLUMNS[0]));
    expect(g.x).toBeGreaterThanOrEqual(0);
    expect(g.x + g.width, 'inside the KW column').toBeLessThanOrEqual(56);
    expect(g.x + g.width, 'left of the first lane').toBeLessThanOrEqual(first.x);
    await expect(page.getByText('KW 41', { exact: true })).toBeInViewport();
  });

  test('r13-kb1 (KB1-E2, P12-B4): iPad portrait – entering and leaving the mode, the name never jumps; it glides along BM-09', async ({ page }) => {
    await expectNameWithoutJump(page, 'touch 820', true);
  });

  test('r13-kb1 (R13-KB1-B1): iPad portrait, eight columns – the board scrolls sideways, the name still glides, no jump', async ({ page }) => {
    await expectSidewaysNameWithoutJump(page, 'touch 820, 8 columns');
  });

  test.describe('iPad landscape 1180', () => {
    test.use({ viewport: { width: 1180, height: 820 } });
    test('r13-kb1 (KB1-E2, P12-B4): iPad landscape – the name never jumps; it glides along BM-09', async ({ page }) => {
      await expectNameWithoutJump(page, 'touch 1180', true);
    });
  });
});

// the edit mode's look (r12s/p12: X, colour dot, hint) – new baselines for this package only
for (const scheme of ['light', 'dark'] as const) {
  test.describe(`r12s/p12 visual ${scheme}`, { tag: ['@desktop', '@spalten'] }, () => {
    test.use({ colorScheme: scheme });
    test(`edit mode ${scheme} @visual`, async ({ page }) => {
      await gotoReady(page, '/');
      await spaltenBearbeitenUmschalten(page);
      await page.mouse.move(30, 880);
      await page.waitForTimeout(500);
      await expect(page).toHaveScreenshot(`edit-mode-${scheme}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled', clip: { x: 0, y: 0, width: 1440, height: 330 } });
    });
  });
}
