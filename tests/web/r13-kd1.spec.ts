// r13-kd1 (Auftrag runde13-kalender, Paket KD1 „Zeitbereiche robust“; Durchsicht CAL-02, CAL-18, KV-06, KV-08). Anlauf:
// requirements 1 to 3 – the shared line of two ranges without a gap moves both ways (divider), an edge pushes its neighbour
// (two pills) and lets it go back to its old place, Alt opens a gap, keys after the window-splitter pattern; zones never overlap
// (mouse at gaps 0 and 10 px, touch ≥ 44 px at 0, 8 and 20 px); a 15-min range no longer inflates the other bands and line and
// pointer stay together in every band (each has its own scale); one undo entry per drag; renders only per snap step.
// The rest (requirements 4 and 5, KV-07, KV-08, V416, CAL-24): a whole range moves at its band (mouse and touch, by keys too)
// and pushes like an edge; „+“ in a gap of 30 min and more lays a range into exactly that gap (touch: two taps); the window
// reads „930“ and fits the neighbour („Übernehmen und anpassen“); the axis shows the name first and „08:00–12:00 · 4 h“ below,
// quiet hour lines in the bands; a short band between two gaps keeps 44-px zones at touch (R13-KD1-B1).
// The picture „before“ (CAL-02 reading A on the unchanged tree) lies in docs/nachweise/runde13/r13-kd1/vorher-lesart-a.png.
// Los KD, gesammelte Verbesserungsrunde: Tab walks the axis in its order (B5), Esc in a drag leaves no focus ring (B4), the narrow
// axis shows long names whole (B3), the blocking touchmove listener sits on the bands (B6), a move during the hold reaches the
// line at the activation (B7, a guard).

import type { CDPSession, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';

const bandLabel = (page: Page, name: string) => page.locator(`[aria-label^="${name}, "][aria-label$=" – bearbeiten"]`);
const zone = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const singlePill = (page: Page) => page.getByText(/^(ab|bis) \d\d:\d\d$/);
const namedPill = (page: Page, text: string) => page.getByText(text, { exact: true });
const guideLine = (page: Page) => page.locator('[data-rangeguide="1"]');
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const DIVIDER = 'Grenze zwischen Vormittag und Nachmittagsschicht ziehen';

interface Band {
  name: string;
  from: number;
  to: number;
  top: number;
  height: number;
}

/** All bands of the axis with their minutes and boxes (the frozen layout of the moment), in time order. */
async function bands(page: Page): Promise<Band[]> {
  const out = await page.locator('[aria-label$=" – bearbeiten"]').evaluateAll((els) =>
    els
      .map((el) => {
        const m = /^(.+), (\d\d:\d\d)–(\d\d:\d\d) – bearbeiten$/.exec(el.getAttribute('aria-label') ?? '');
        const r = el.getBoundingClientRect();
        return m && r.height > 0 ? { name: m[1], from: m[2], to: m[3], top: r.top, height: r.height } : null;
      })
      .filter((x): x is { name: string; from: string; to: string; top: number; height: number } => !!x),
  );
  return out.map((b) => ({ ...b, from: toMin(b.from), to: toMin(b.to) })).sort((a, b) => a.from - b.from);
}

/** Screen y of a minute on the layout of `bs` (inside a band its own scale, in a gap the gap's). */
function yOf(bs: readonly Band[], minute: number): number {
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    if (minute >= b.from && minute <= b.to) return b.top + ((minute - b.from) / (b.to - b.from)) * b.height;
    const next = bs[i + 1];
    if (next && minute > b.to && minute < next.from) return b.top + b.height + ((minute - b.to) / (next.from - b.to)) * (next.top - b.top - b.height);
  }
  throw new Error(`minute ${minute} outside the bands`);
}

const range = async (page: Page, name: string) => (await bandLabel(page, name).getAttribute('aria-label')) ?? '';
const expectRange = (page: Page, name: string, from: string, to: string) => expect(bandLabel(page, name)).toHaveAttribute('aria-label', `${name}, ${from}–${to} – bearbeiten`);

/** Centre of the guide line minus the pointer's y (px). */
async function lineOffset(page: Page, pointerY: number): Promise<number> {
  const b = await guideLine(page).boundingBox();
  return b ? b.y + b.height / 2 - pointerY : NaN;
}

/** Mouse drag of a line from `from` to `to` in `steps` moves (pressed until `release` is called). */
async function pressAndMove(page: Page, from: Point, toY: number, steps = 16) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x, from.y + ((toY - from.y) * i) / steps);
    await page.waitForTimeout(16);
  }
}
async function moveTo(page: Page, x: number, fromY: number, toY: number, steps = 10) {
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x, fromY + ((toY - fromY) * i) / steps);
    await page.waitForTimeout(16);
  }
}

/** Which labelled element answers at a point (the zone on top). */
const labelAt = (page: Page, p: Point) =>
  page.evaluate(([x, y]) => {
    let el = document.elementFromPoint(x, y) as HTMLElement | null;
    while (el && !el.getAttribute('aria-label')) el = el.parentElement;
    return el?.getAttribute('aria-label') ?? null;
  }, [p.x, p.y] as const);

/** x for pressing a line: inside the axis, right of the band's text. */
async function axisX(page: Page): Promise<number> {
  const b = await boxOf(bandLabel(page, 'Vormittag'));
  return b.x + b.width - 10;
}

/** Sets a range's times through its window (name kept). */
async function setTimes(page: Page, name: string, from: string, to: string) {
  await bandLabel(page, name).click();
  const dialog = page.getByRole('dialog', { name: new RegExp(`Zeitbereich ${name}`) });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Von', { exact: true }).fill(from);
  await dialog.getByLabel('Bis', { exact: true }).fill(to);
  await dialog.getByText('Übernehmen', { exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expectRange(page, name, from, to);
}

/** Vormittag and Nachmittagsschicht without a gap: the end of Vormittag pulled onto 13:00 (stops there, nothing pushed). */
async function closeGap(page: Page) {
  const x = await axisX(page);
  const bs = await bands(page);
  const from = { x, y: yOf(bs, 12 * 60) };
  await pressAndMove(page, from, yOf(bs, 13 * 60));
  await expect(singlePill(page)).toHaveText('bis 13:00');
  await page.mouse.up();
  await expectRange(page, 'Vormittag', '08:00', '13:00');
  await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
  await expect(zone(page, DIVIDER)).toHaveCount(1);
  await page.waitForTimeout(400); // bands glide (BAND_SLIDE)
}

test.describe('r13-kd1 – Zeitbereiche: Teiler und Anschieben (CAL-02 Lesart A)', { tag: ['@kalender'] }, () => {
  test('an edge pushes its neighbour with two pills; one undo entry; the closed line is one divider that moves both ways', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expectRange(page, 'Vormittag', '08:00', '12:00');
    const x = await axisX(page);
    let bs = await bands(page);
    // end of Vormittag down into the Nachmittagsschicht: pushes its start along
    const target = yOf(bs, 13 * 60 + 30);
    await pressAndMove(page, { x, y: yOf(bs, 12 * 60) }, target);
    await expect(namedPill(page, 'Vormittag bis 13:30')).toBeVisible();
    await expect(namedPill(page, 'Nachmittagsschicht ab 13:30')).toBeVisible();
    expect(Math.abs(await lineOffset(page, target))).toBeLessThanOrEqual(1);
    await page.mouse.up();
    await expectRange(page, 'Vormittag', '08:00', '13:30');
    await expectRange(page, 'Nachmittagsschicht', '13:30', '17:00');
    await expect(page.getByRole('alert')).toContainText('Grenze der Zeitbereiche geändert');
    // one undo entry for both ranges
    await page.keyboard.press('Control+z');
    await expectRange(page, 'Vormittag', '08:00', '12:00');
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
    await page.waitForTimeout(400);

    await closeGap(page);
    // the shared line: one zone answers there – the divider (before: only „Beginn von Nachmittagsschicht“, CAL-02)
    bs = await bands(page);
    const line = yOf(bs, 13 * 60);
    expect(await labelAt(page, { x, y: line })).toBe(DIVIDER);
    await expect(zone(page, 'Ende von Vormittag ziehen')).toHaveCount(0);
    await expect(zone(page, 'Beginn von Nachmittagsschicht ziehen')).toHaveCount(0);
    // up: the Nachmittagsschicht grows, the Vormittag shrinks
    const up = yOf(bs, 12 * 60);
    await pressAndMove(page, { x, y: line }, up);
    await expect(namedPill(page, 'Vormittag bis 12:00')).toBeVisible();
    await expect(namedPill(page, 'Nachmittagsschicht ab 12:00')).toBeVisible();
    expect(Math.abs(await lineOffset(page, up))).toBeLessThanOrEqual(1);
    await page.mouse.up();
    await expectRange(page, 'Vormittag', '08:00', '12:00');
    await expectRange(page, 'Nachmittagsschicht', '12:00', '17:00');
    await page.waitForTimeout(400);
    // down: the Vormittag grows
    bs = await bands(page);
    const down = yOf(bs, 14 * 60);
    await pressAndMove(page, { x, y: yOf(bs, 12 * 60) }, down);
    await expect(namedPill(page, 'Vormittag bis 14:00')).toBeVisible();
    expect(Math.abs(await lineOffset(page, down))).toBeLessThanOrEqual(1);
    await page.mouse.up();
    await expectRange(page, 'Vormittag', '08:00', '14:00');
    await expectRange(page, 'Nachmittagsschicht', '14:00', '17:00');
    await page.keyboard.press('Control+z');
    await expectRange(page, 'Vormittag', '08:00', '12:00');
    await expectRange(page, 'Nachmittagsschicht', '12:00', '17:00');
  });

  test('pushed, never pulled: back in the same drag the neighbour returns to its old place, the gap is there again', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const x = await axisX(page);
    const bs = await bands(page);
    const start = yOf(bs, 17 * 60);
    await pressAndMove(page, { x, y: start }, yOf(bs, 18 * 60 + 30));
    await expect(namedPill(page, 'Nachmittagsschicht bis 18:30')).toBeVisible();
    await expect(namedPill(page, 'Abendaktivität ab 18:30')).toBeVisible();
    await moveTo(page, x, yOf(bs, 18 * 60 + 30), yOf(bs, 17 * 60 + 30));
    await expect(singlePill(page)).toHaveText('bis 17:30');
    await page.mouse.up();
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:30');
    await expectRange(page, 'Abendaktivität', '18:00', '22:00');
    await expect(page.getByRole('alert')).toContainText('Ende des Zeitbereichs geändert');
  });

  test('Alt on the divider moves only the shrinking side: a gap opens', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await closeGap(page);
    const x = await axisX(page);
    const bs = await bands(page);
    const line = yOf(bs, 13 * 60);
    await page.mouse.move(x, line);
    await page.mouse.down();
    await page.keyboard.down('Alt');
    await moveTo(page, x, line, yOf(bs, 12 * 60), 16);
    await expect(singlePill(page)).toHaveText('bis 12:00');
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expectRange(page, 'Vormittag', '08:00', '12:00');
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
    await expect(zone(page, 'Ende von Vormittag ziehen')).toHaveCount(1);
  });

  test('keys: the line is a separator; ↑/↓ one step, Umschalt one hour, a push makes it a divider and keeps the focus, Enter opens the window', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const end = zone(page, 'Ende von Vormittag ziehen');
    await expect(end).toHaveAttribute('role', 'separator');
    await expect(end).toHaveAttribute('aria-valuetext', '12:00');
    await end.focus();
    await page.keyboard.press('ArrowDown');
    await expectRange(page, 'Vormittag', '08:00', '12:15');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Ende von Vormittag ziehen');
    await page.keyboard.press('Shift+ArrowDown');
    await expectRange(page, 'Vormittag', '08:00', '13:15');
    await expectRange(page, 'Nachmittagsschicht', '13:15', '17:00');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', DIVIDER);
    await page.keyboard.press('ArrowUp');
    await expectRange(page, 'Vormittag', '08:00', '13:00');
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
    await page.keyboard.press('Alt+ArrowUp');
    await expectRange(page, 'Vormittag', '08:00', '12:45');
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Ende von Vormittag ziehen');
    // Pos1/Ende: as far as the line may go – the end pushes the neighbour to its 15 min, then the divider back to the start's 15 min
    await page.keyboard.press('End');
    await expectRange(page, 'Vormittag', '08:00', '16:45');
    await expectRange(page, 'Nachmittagsschicht', '16:45', '17:00');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', DIVIDER);
    await page.keyboard.press('Home');
    await expectRange(page, 'Vormittag', '08:00', '08:15');
    await expectRange(page, 'Nachmittagsschicht', '08:15', '17:00');
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', DIVIDER);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: /Zeitbereich Vormittag/ })).toBeVisible();
  });

  test('mouse: zones never overlap at gaps 0 and 10 px, each line answers with its own zone', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const x = await axisX(page);
    let bs = await bands(page);
    // 10 px of gap in the band scale of this screen (minutes rounded)
    const ppm = bs[0].height / (bs[0].to - bs[0].from);
    const gapMin = Math.max(1, Math.round(10 / ppm));
    await setTimes(page, 'Vormittag', '08:00', hm(13 * 60 - gapMin));
    await page.waitForTimeout(400);
    bs = await bands(page);
    const endBox = await boxOf(zone(page, 'Ende von Vormittag ziehen'));
    const startBox = await boxOf(zone(page, 'Beginn von Nachmittagsschicht ziehen'));
    const gapPx = bs[1].top - (bs[0].top + bs[0].height);
    console.log(JSON.stringify({ ppm, gapMin, gapPx, endBox, startBox }));
    expect(Math.abs(gapPx - 10)).toBeLessThanOrEqual(1.5);
    expect(endBox.y + endBox.height).toBeLessThanOrEqual(startBox.y + 0.5);
    expect(await labelAt(page, { x, y: bs[0].top + bs[0].height - 0.5 })).toBe('Ende von Vormittag ziehen');
    expect(await labelAt(page, { x, y: bs[1].top + 0.5 })).toBe('Beginn von Nachmittagsschicht ziehen');
    // gap 0: one divider, one zone
    await setTimes(page, 'Vormittag', '08:00', '13:00');
    await expect(zone(page, DIVIDER)).toHaveCount(1);
    expect((await boxOf(zone(page, DIVIDER))).height).toBeCloseTo(10, 0);
  });
});

test.describe('r13-kd1 – Maßstab: ein kurzer Bereich bläht nichts auf, Linie und Zeiger bleiben beisammen (CAL-18, KV-08)', { tag: ['@kalender'] }, () => {
  test('a 15-min range: the other bands keep their share ± 1 px, no scrolling; line and pointer ± 1 px in a gap and a band of their own scale', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByLabel('Zeitbereich hinzufügen').click();
    await expect(page.getByRole('alert')).toContainText('Zeitbereich angelegt');
    const dialog = page.getByRole('dialog', { name: /Zeitbereich Neuer Bereich/ });
    await dialog.getByLabel('Name des Zeitbereichs').fill('Kurz');
    await dialog.getByLabel('Von', { exact: true }).fill('12:15');
    await dialog.getByLabel('Bis', { exact: true }).fill('12:30');
    await dialog.getByText('Übernehmen', { exact: true }).click();
    await expectRange(page, 'Kurz', '12:15', '12:30');
    await page.waitForTimeout(500);
    const bs = await bands(page);
    const kurz = bs.find((b) => b.name === 'Kurz')!;
    expect(kurz.height).toBeCloseTo(64, 0);
    // fit first: what the long bands and the gaps share = all minus the 64 px of the short band
    const first = bs[0];
    const last = bs[bs.length - 1];
    const total = last.top + last.height - first.top;
    const share = (total - 64) / (last.to - first.from - 15);
    for (const b of bs.filter((x) => x.name !== 'Kurz')) expect(Math.abs(b.height - (b.to - b.from) * share)).toBeLessThanOrEqual(1);
    // no scrolling at 1440 × 900: the day body (the scroller that holds the bands) fits its content
    const scroll = await bandLabel(page, 'Kurz').evaluate((band) => {
      let el = band.parentElement;
      while (el && !/(auto|scroll)/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
      return el ? { scroll: el.scrollHeight, client: el.clientHeight } : null;
    });
    expect(scroll).not.toBeNull();
    expect(scroll!.scroll).toBeLessThanOrEqual(scroll!.client + 1);
    // the end of „Kurz“ down: through the gap (gap scale) into the Nachmittagsschicht (its scale, pushing it)
    const x = await axisX(page);
    const from = { x, y: yOf(bs, 12 * 60 + 30) };
    const stops = [12 * 60 + 45, 13 * 60, 13 * 60 + 30, 14 * 60 + 15];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    let y = from.y;
    const offsets: number[] = [];
    for (const m of stops) {
      const to = yOf(bs, m);
      await moveTo(page, x, y, to, 8);
      y = to;
      await expect(page.getByText(new RegExp(`bis ${hm(m)}$`))).toBeVisible();
      offsets.push(await lineOffset(page, to));
    }
    console.log(JSON.stringify({ share, kurz: kurz.height, offsets }));
    for (const o of offsets) expect(Math.abs(o)).toBeLessThanOrEqual(1);
    await page.mouse.up();
    await expectRange(page, 'Kurz', '12:15', '14:15');
    await expectRange(page, 'Nachmittagsschicht', '14:15', '17:00');
  });

  test('renders: moving the divider renders only the guide, at most once per snap step; the drop renders the axis (counter-check)', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, ['RangeAxis', 'RangeEdgeZone', 'RangeEdgeGuide']);
    await gotoReady(page, '/calendar');
    await closeGap(page);
    const x = await axisX(page);
    const bs = await bands(page);
    const line = yOf(bs, 13 * 60);
    expect(await startRenderCount(page)).toBeGreaterThanOrEqual(6);
    const c0 = await readRenderCount(page);
    const MOVES = 50;
    const DIST = 200;
    await page.mouse.move(x, line);
    await page.mouse.down();
    await page.mouse.move(x, line - 3);
    await expect(namedPill(page, 'Vormittag bis 13:00')).toBeVisible();
    await page.waitForTimeout(100);
    const c1 = await readRenderCount(page);
    for (let i = 1; i <= MOVES; i++) {
      await page.mouse.move(x, line - 3 - ((DIST - 3) * i) / MOVES);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    const c2 = await readRenderCount(page);
    await page.mouse.up();
    await page.waitForTimeout(400);
    const c3 = await readRenderCount(page);
    const newTo = toMin(/–(\d\d:\d\d)/.exec(await range(page, 'Vormittag'))![1]);
    const crossed = (13 * 60 - newTo) / 15;
    const d = (a: Record<string, number>, b: Record<string, number>, k: string) => a[k] - b[k];
    console.log(JSON.stringify({ c0, c1, c2, c3, newTo, crossed }));
    expect(crossed).toBeGreaterThanOrEqual(4);
    expect(d(c1, c0, 'RangeAxis') + d(c1, c0, 'RangeEdgeZone')).toBe(0);
    expect(d(c2, c1, 'RangeAxis') + d(c2, c1, 'RangeEdgeZone')).toBe(0);
    expect(d(c2, c1, 'RangeEdgeGuide')).toBeLessThanOrEqual(crossed);
    expect(d(c2, c1, 'RangeEdgeGuide')).toBeGreaterThanOrEqual(1);
    expect(d(c2, c1, 'RangeEdgeGuide')).toBeLessThan(MOVES / 2);
    // counter-check: the counter counts – the drop renders the axis with the new set
    expect(d(c3, c2, 'RangeAxis')).toBeGreaterThanOrEqual(1);
  });
});

/** Touch through CDP: hold until the line draws, move, lift. */
async function touchLine(cdp: CDPSession, page: Page, from: Point, toY: number, during?: () => Promise<void>) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  await page.waitForTimeout(350);
  for (let i = 1; i <= 16; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + ((toY - from.y) * i) / 16, id: 1 }] });
    await page.waitForTimeout(16);
  }
  if (during) await during();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test.describe('r13-kd1 – iPad: Griffzonen und Teiler am Touch', { tag: ['@kalender'] }, () => {
  test('zones ≥ 44 px at gaps 0, 8 and 20 px, never overlapping; the divider moves both ways by touch', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const x = await axisX(page);
    let bs = await bands(page);
    const ppm = bs[0].height / (bs[0].to - bs[0].from);
    const report: Record<string, unknown>[] = [];
    for (const px of [8, 20]) {
      // 8 px: a 5-min gap (drawn at its 8-px minimum); 20 px in this screen's band scale
      const gapMin = px === 8 ? 5 : Math.round(20 / ppm);
      await setTimes(page, 'Vormittag', '08:00', hm(13 * 60 - gapMin));
      await page.waitForTimeout(400);
      bs = await bands(page);
      const gapPx = bs[1].top - (bs[0].top + bs[0].height);
      const endBox = await boxOf(zone(page, 'Ende von Vormittag ziehen'));
      const startBox = await boxOf(zone(page, 'Beginn von Nachmittagsschicht ziehen'));
      report.push({ px, gapMin, gapPx, endBox, startBox });
      expect(Math.abs(gapPx - px)).toBeLessThanOrEqual(1.5);
      expect(endBox.height).toBeGreaterThanOrEqual(44);
      expect(startBox.height).toBeGreaterThanOrEqual(44);
      expect(endBox.y + endBox.height).toBeLessThanOrEqual(startBox.y + 0.5);
      // each zone holds its own line
      expect(endBox.y).toBeLessThanOrEqual(bs[0].top + bs[0].height);
      expect(endBox.y + endBox.height).toBeGreaterThanOrEqual(bs[0].top + bs[0].height);
      expect(startBox.y).toBeLessThanOrEqual(bs[1].top);
      expect(startBox.y + startBox.height).toBeGreaterThanOrEqual(bs[1].top);
    }
    // gap 0: the divider, one zone of 44 px
    await setTimes(page, 'Vormittag', '08:00', '13:00');
    await page.waitForTimeout(400);
    const divBox = await boxOf(zone(page, DIVIDER));
    report.push({ px: 0, divBox });
    console.log(JSON.stringify(report));
    expect(divBox.height).toBeGreaterThanOrEqual(44);
    // by touch: up (Nachmittagsschicht longer), then down (Vormittag longer)
    bs = await bands(page);
    const cdp = await page.context().newCDPSession(page);
    try {
      await touchLine(cdp, page, { x, y: yOf(bs, 13 * 60) }, yOf(bs, 12 * 60), async () => {
        await expect(namedPill(page, 'Nachmittagsschicht ab 12:00')).toBeVisible();
      });
      await expectRange(page, 'Vormittag', '08:00', '12:00');
      await expectRange(page, 'Nachmittagsschicht', '12:00', '17:00');
      await page.waitForTimeout(400);
      bs = await bands(page);
      await touchLine(cdp, page, { x, y: yOf(bs, 12 * 60) }, yOf(bs, 14 * 60), async () => {
        await expect(namedPill(page, 'Vormittag bis 14:00')).toBeVisible();
      });
      await expectRange(page, 'Vormittag', '08:00', '14:00');
      await expectRange(page, 'Nachmittagsschicht', '14:00', '17:00');
    } finally {
      await cdp.detach();
    }
  });
});

// ── the rest of the package: requirements 4 and 5 ──

const gapButton = (page: Page, span: string) => page.getByRole('button', { name: `Zeitbereich ${span} anlegen`, exact: true });
const lineY = async (page: Page, mark: string) => {
  const b = await page.locator(`[data-rangeguide="${mark}"]`).boundingBox();
  return b ? b.y + b.height / 2 : NaN;
};

/** The middle of a band's free part (below its start zone, above its end zone): where name and time move the range. */
async function bandBody(page: Page, name: string): Promise<Point> {
  const b = await boxOf(bandLabel(page, name));
  return { x: b.x + 24, y: b.y + b.height / 2 };
}

test.describe('r13-kd1 – ganzen Bereich verschieben, „+“ in Lücken, Fenster passt an (KV-07, CAL-24)', { tag: ['@kalender'] }, () => {
  test('a whole range moves at its band with its duration and pushes its neighbour; two lines and the span; one undo entry; a click opens the window', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const bs = await bands(page);
    const from = await bandBody(page, 'Nachmittagsschicht');
    const grabbed = 13 * 60 + ((from.y - yOf(bs, 13 * 60)) / (yOf(bs, 17 * 60) - yOf(bs, 13 * 60))) * 240;
    // 90 min down in the band's own scale: 14:30–18:30, the start of „Abendaktivität“ is pushed to 18:30
    const to = yOf(bs, Math.min(17 * 60, grabbed + 90));
    await pressAndMove(page, from, to);
    await expect(namedPill(page, 'Nachmittagsschicht 14:30–18:30')).toBeVisible();
    await expect(namedPill(page, 'Abendaktivität ab 18:30')).toBeVisible();
    // the two lines lie on the new start and end (the layout of the moment)
    expect(Math.abs((await lineY(page, '1')) - yOf(bs, 14 * 60 + 30))).toBeLessThanOrEqual(1);
    expect(Math.abs((await lineY(page, 'end')) - yOf(bs, 18 * 60 + 30))).toBeLessThanOrEqual(1);
    await page.mouse.up();
    await expectRange(page, 'Nachmittagsschicht', '14:30', '18:30');
    await expectRange(page, 'Abendaktivität', '18:30', '22:00');
    await expect(page.getByRole('alert')).toContainText('Zeitbereich verschoben');
    await page.keyboard.press('Control+z');
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
    await expectRange(page, 'Abendaktivität', '18:00', '22:00');
    await page.waitForTimeout(400);
    // a click without a move opens the window, as before (D4)
    await bandLabel(page, 'Nachmittagsschicht').click();
    await expect(page.getByRole('dialog', { name: /Zeitbereich Nachmittagsschicht/ })).toBeVisible();
  });

  test('renders: moving a whole range renders only the guide, at most once per snap step; the drop renders the axis and the bands (counter-check)', { tag: '@desktop' }, async ({ page }) => {
    await installRenderCounter(page, ['RangeAxis', 'RangeBand', 'RangeEdgeZone', 'RangeEdgeGuide']);
    await gotoReady(page, '/calendar');
    const from = await bandBody(page, 'Nachmittagsschicht');
    expect(await startRenderCount(page)).toBeGreaterThanOrEqual(6);
    const c0 = await readRenderCount(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + 6);
    // lifted (from 4 px on); 6 px may already be past the half step of the grid
    await expect(page.getByText(/^Nachmittagsschicht \d\d:\d\d–\d\d:\d\d$/)).toBeVisible();
    await page.waitForTimeout(100);
    const c1 = await readRenderCount(page);
    const MOVES = 50;
    const DIST = 150;
    for (let i = 1; i <= MOVES; i++) {
      await page.mouse.move(from.x, from.y + 6 + ((DIST - 6) * i) / MOVES);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(100);
    const c2 = await readRenderCount(page);
    await page.mouse.up();
    await page.waitForTimeout(400);
    const c3 = await readRenderCount(page);
    const newFrom = toMin(/, (\d\d:\d\d)–/.exec(await range(page, 'Nachmittagsschicht'))![1]);
    const steps = (newFrom - 13 * 60) / 15;
    const d = (a: Record<string, number>, b: Record<string, number>, k: string) => a[k] - b[k];
    console.log(JSON.stringify({ c0, c1, c2, c3, newFrom, steps }));
    expect(steps).toBeGreaterThanOrEqual(4);
    for (const k of ['RangeAxis', 'RangeEdgeZone']) expect(d(c2, c0, k)).toBe(0);
    // the band renders once when the mouse enters it (its hover), never while it is drawn
    expect(d(c1, c0, 'RangeBand')).toBeLessThanOrEqual(1);
    expect(d(c2, c1, 'RangeBand')).toBe(0);
    expect(d(c2, c1, 'RangeEdgeGuide')).toBeGreaterThanOrEqual(1);
    expect(d(c2, c1, 'RangeEdgeGuide')).toBeLessThanOrEqual(steps);
    // counter-check: the counter counts – the drop renders the axis and its bands with the new set
    expect(d(c3, c2, 'RangeAxis')).toBeGreaterThanOrEqual(1);
    expect(d(c3, c2, 'RangeBand')).toBeGreaterThanOrEqual(1);
  });

  test('moved away from its neighbour without a gap, a range opens one (pushed, never pulled); keys move the focused band', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await closeGap(page);
    const band = bandLabel(page, 'Nachmittagsschicht');
    await band.focus();
    await page.keyboard.press('ArrowDown');
    await expectRange(page, 'Nachmittagsschicht', '13:15', '17:15');
    await expectRange(page, 'Vormittag', '08:00', '13:00');
    await expect(zone(page, 'Ende von Vormittag ziehen')).toHaveCount(1);
    await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Nachmittagsschicht, 13:15–17:15 – bearbeiten');
    await page.keyboard.press('Shift+ArrowDown');
    await expectRange(page, 'Nachmittagsschicht', '14:15', '18:15');
    await expectRange(page, 'Abendaktivität', '18:15', '22:00');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: /Zeitbereich Nachmittagsschicht/ })).toBeVisible();
  });

  test('„+“ in a gap of 30 min and more lays a range into exactly that gap and opens it; it then meets both neighbours', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const plus = gapButton(page, '12:00–13:00');
    await expect(plus).toHaveCount(1);
    await plus.hover();
    await plus.click();
    await expect(page.getByRole('alert')).toContainText('Zeitbereich angelegt');
    const dialog = page.getByRole('dialog', { name: /Zeitbereich Neuer Bereich/ });
    await dialog.getByLabel('Name des Zeitbereichs').fill('Mittag');
    await dialog.getByText('Übernehmen', { exact: true }).click();
    await expectRange(page, 'Mittag', '12:00', '13:00');
    await expect(zone(page, 'Grenze zwischen Vormittag und Mittag ziehen')).toHaveCount(1);
    await expect(zone(page, 'Grenze zwischen Mittag und Nachmittagsschicht ziehen')).toHaveCount(1);
    await expect(gapButton(page, '12:00–13:00')).toHaveCount(0);
  });

  test('the window reads „930“ and „8“, names the neighbour\'s new start and fits it in one undo entry; shut below 15 min', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await bandLabel(page, 'Vormittag').click();
    const dialog = page.getByRole('dialog', { name: /Zeitbereich Vormittag/ });
    const von = dialog.getByLabel('Von', { exact: true });
    const bis = dialog.getByLabel('Bis', { exact: true });
    await von.fill('8');
    await bis.fill('1650');
    await expect(dialog.getByText('„Nachmittagsschicht“ hätte dann weniger als 15 Minuten', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Übernehmen', exact: true })).toBeDisabled();
    await bis.fill('1330');
    await von.focus(); // leaving „Bis“ shows what was read
    await expect(bis).toHaveValue('13:30');
    await expect(dialog.getByText('Nachmittagsschicht beginnt dann 13:30', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Übernehmen und anpassen', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expectRange(page, 'Vormittag', '08:00', '13:30');
    await expectRange(page, 'Nachmittagsschicht', '13:30', '17:00');
    await page.keyboard.press('Control+z');
    await expectRange(page, 'Vormittag', '08:00', '12:00');
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
  });

  test('the list in the settings stands in time order; „+ Zeitbereich“ there takes the first gap of an hour (one rule)', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: '+ Zeitbereich' }).click();
    const names = page.getByRole('textbox', { name: 'Name des Zeitbereichs' });
    await expect(names).toHaveCount(4);
    // the new range in the lunch gap 12:00–13:00 stands second, not at the bottom
    await expect(page.getByRole('textbox', { name: 'Neuer Bereich: Von', exact: true })).toHaveValue('12:00');
    await expect(page.getByRole('textbox', { name: 'Neuer Bereich: Bis', exact: true })).toHaveValue('13:00');
    await expect(names.nth(1)).toHaveValue('Neuer Bereich');
  });
});

test.describe('r13-kd1 – Achse nach V416: Name zuerst, Zeit und Dauer darunter, Stundenstriche (KV-08)', { tag: ['@kalender'] }, () => {
  // r14-ka1 (E12, E13; L-78): the strip shows the short name and the start time turned by −90° – until then the name first and
  // left, below it „08:00–12:00 · 4 h“ (V416), and every gap of 24 px its span in small type
  test('short name and start time turned in the strip; three quiet hour lines inside a 4-h band; a gap names its span to assistive technology', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const band = bandLabel(page, 'Vormittag');
    const label = band.locator('[data-rangelabel]');
    await expect(label).toHaveText('Vormittag08:00');
    const n = await boxOf(label);
    expect(n.height).toBeGreaterThan(n.width);
    // hour lines: 9, 10, 11 in the Vormittag, likewise in the two other 4-h bands; each on its minute ± 1 px
    const ticks = page.locator('[data-tabscene="active"] [data-hourtick="1"]');
    await expect(ticks).toHaveCount(9);
    const bs = await bands(page);
    const ys = (await ticks.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))).sort((a, b) => a - b);
    const want = [9, 10, 11, 14, 15, 16, 19, 20, 21].map((h) => yOf(bs, h * 60));
    ys.forEach((y, i) => expect(Math.abs(y - want[i])).toBeLessThanOrEqual(1));
    // the 60-min gaps (about 40 px here) are too short for their span turned: they name it in their assistive name
    await expect(gapButton(page, '12:00–13:00')).toBeVisible();
  });

  test('R13-KD1-B5: Tab walks the axis top to bottom – a band’s start line, the band, its end line, the gap, the next start line …', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await zone(page, 'Beginn von Vormittag ziehen').focus();
    const seen: { label: string; y: number }[] = [];
    for (let k = 0; k < 11; k++) {
      if (k > 0) await page.keyboard.press('Tab');
      seen.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const r = el.getBoundingClientRect();
          return { label: el.getAttribute('aria-label') ?? '', y: r.top + r.height / 2 };
        }),
      );
    }
    expect(seen.map((s) => s.label)).toEqual([
      'Beginn von Vormittag ziehen',
      'Vormittag, 08:00–12:00 – bearbeiten',
      'Ende von Vormittag ziehen',
      'Zeitbereich 12:00–13:00 anlegen',
      'Beginn von Nachmittagsschicht ziehen',
      'Nachmittagsschicht, 13:00–17:00 – bearbeiten',
      'Ende von Nachmittagsschicht ziehen',
      'Zeitbereich 17:00–18:00 anlegen',
      'Beginn von Abendaktivität ziehen',
      'Abendaktivität, 18:00–22:00 – bearbeiten',
      'Ende von Abendaktivität ziehen',
    ]);
    for (let k = 1; k < seen.length; k++) expect(seen[k].y, `${seen[k].label} below ${seen[k - 1].label}`).toBeGreaterThan(seen[k - 1].y);
  });

  test('R13-KD1-B4: Esc in the drag of a band or a line cancels it and leaves no focus ring behind', { tag: '@desktop' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    // a ring = the focus on a band or a line with :focus-visible (a key after a mouse press shows it)
    const ringed = () =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return !!el && el !== document.body && el.matches(':focus-visible') && !!el.closest('[aria-label$=" – bearbeiten"], [role="separator"]');
      });
    const from = await bandBody(page, 'Nachmittagsschicht');
    await pressAndMove(page, from, from.y + 60);
    await expect(guideLine(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(guideLine(page)).toBeHidden();
    await page.mouse.up();
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:00');
    expect(await ringed(), 'no ring around the band after Esc').toBe(false);
    // the next drag starts without one either
    await pressAndMove(page, from, from.y + 30);
    expect(await ringed(), 'none during the next drag').toBe(false);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    // a line
    const x = await axisX(page);
    const bs = await bands(page);
    await pressAndMove(page, { x, y: yOf(bs, 12 * 60) }, yOf(bs, 12 * 60) + 30);
    await expect(singlePill(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expectRange(page, 'Vormittag', '08:00', '12:00');
    expect(await ringed(), 'no ring around the line after Esc').toBe(false);
  });
});

/** One finger tap through CDP. */
async function touchTap(cdp: CDPSession, p: Point) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test.describe('r13-kd1 – iPad: Bereich verschieben, „+“ mit zwei Tipps, kurze Bänder (KV-07, R13-KD1-B1)', { tag: ['@kalender'] }, () => {
  test('touch: holding the band moves the whole range; the first tap in a gap shows „+“, the second lays the range', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const bs = await bands(page);
    const from = await bandBody(page, 'Nachmittagsschicht');
    const cdp = await page.context().newCDPSession(page);
    try {
      // 60 min down in the band's scale: 14:00–18:00 (meets „Abendaktivität“, pushes nothing)
      const ppm = (yOf(bs, 17 * 60) - yOf(bs, 13 * 60)) / 240;
      await touchLine(cdp, page, from, from.y + 60 * ppm, async () => {
        await expect(namedPill(page, 'Nachmittagsschicht 14:00–18:00')).toBeVisible();
      });
      await expectRange(page, 'Nachmittagsschicht', '14:00', '18:00');
      await expectRange(page, 'Abendaktivität', '18:00', '22:00');
      await page.waitForTimeout(400);
      // the lunch gap, now 12:00–14:00: one tap shows the „+“, nothing is laid yet; the second lays the range
      const plus = await boxOf(gapButton(page, '12:00–14:00'));
      const mid = { x: plus.x + plus.width / 2, y: plus.y + plus.height / 2 };
      expect(await labelAt(page, mid)).toBe('Zeitbereich 12:00–14:00 anlegen');
      await touchTap(cdp, mid);
      await expect(page.locator('[data-rangeplus="1"]')).toBeVisible();
      await expect(bandLabel(page, 'Neuer Bereich')).toHaveCount(0);
      await touchTap(cdp, mid);
      await expect(page.getByRole('alert')).toContainText('Zeitbereich angelegt');
      await expectRange(page, 'Neuer Bereich', '12:00', '14:00');
    } finally {
      await cdp.detach();
    }
  });

  test('R13-KD1-B1: a 15-min band between a 15-min and a 30-min gap keeps both its zones ≥ 44 px, none overlapping', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await page.getByLabel('Zeitbereich hinzufügen').click();
    const dialog = page.getByRole('dialog', { name: /Zeitbereich Neuer Bereich/ });
    await dialog.getByLabel('Name des Zeitbereichs').fill('Kurz');
    await dialog.getByLabel('Von', { exact: true }).fill('12:15');
    await dialog.getByLabel('Bis', { exact: true }).fill('12:30');
    await dialog.getByText('Übernehmen', { exact: true }).click();
    await expectRange(page, 'Kurz', '12:15', '12:30');
    await page.waitForTimeout(500);
    const bs = await bands(page);
    const labels = ['Ende von Vormittag ziehen', 'Beginn von Kurz ziehen', 'Ende von Kurz ziehen', 'Beginn von Nachmittagsschicht ziehen'];
    const lines = [12 * 60, 12 * 60 + 15, 12 * 60 + 30, 13 * 60].map((m) => yOf(bs, m));
    const boxes = await Promise.all(labels.map((l) => boxOf(zone(page, l))));
    console.log(JSON.stringify({ lines, boxes }));
    boxes.forEach((b, i) => {
      expect(b.height).toBeGreaterThanOrEqual(44 - 0.5);
      expect(b.y).toBeLessThanOrEqual(lines[i]);
      expect(b.y + b.height).toBeGreaterThanOrEqual(lines[i]);
      if (i > 0) expect(boxes[i - 1].y + boxes[i - 1].height).toBeLessThanOrEqual(b.y + 0.5);
    });
  });

  // r14-ka1 (E12, E13; L-78): the names no longer stand across in an axis of 88 to 160 px (R13-KD1-B3, r13-si1: whole on two or three
  // lines, broken at syllables) – the strip shows each range's short name turned, never cut, and keeps the full name in the band's
  // assistive name (SI-E3: without soft hyphens)
  test('R13-KD1-B3 (E13): in the strip a long name stands as its short name, turned and whole; the full name stays the assistive name', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const band = bandLabel(page, 'Nachmittagsschicht');
    await expect(band).toBeVisible();
    expect(Math.abs((await boxOf(band)).width - 44), 'the strip at the touch (E12)').toBeLessThanOrEqual(0.5);
    for (const [name, short] of [
      ['Vormittag', 'Vormittag'],
      ['Nachmittagsschicht', 'Nachmit.'],
      ['Abendaktivität', 'Abendakti.'],
    ]) {
      const text = bandLabel(page, name).locator('[data-rangelabel]').getByText(short, { exact: true });
      await expect(text).toBeVisible();
      // whole: nothing clipped along its line
      const fit = await text.evaluate((el) => ({ w: el.scrollWidth - el.clientWidth, h: el.scrollHeight - el.clientHeight }));
      expect(fit.w, `${name}: nothing cut`).toBeLessThanOrEqual(1);
      expect(fit.h, `${name}: one line`).toBeLessThanOrEqual(1);
      // the assistive name keeps the plain full name (SI-E3)
      await expect(bandLabel(page, name)).toHaveAttribute('aria-label', new RegExp(`^${name}, `));
      expect(await bandLabel(page, name).getAttribute('aria-label')).not.toContain('­');
    }
    const b = await boxOf(band);
    await page.screenshot({ path: test.info().outputPath('ipad-streifen-kuerzel.png'), clip: { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: b.width + 8, height: b.height + 8 } });
  });

  test('R13-KD1-B6: the listener that holds the page while a band moves sits on the bands – none on the document (since r13-zh1) or the window', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(bandLabel(page, 'Vormittag')).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    try {
      const blocking = async (expression: string) => {
        const { result } = await cdp.send('Runtime.evaluate', { expression });
        if (!result.objectId) return -1;
        const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
        return listeners.filter((l) => l.type === 'touchmove' && !l.passive).length;
      };
      // r13-zh1 (ZH1-E1): the board drag's listener left the document too (until then 1, DragContext Runde 11 D4) – it hangs on
      // each card body (holdPageScroll.ts); the axis adds none
      expect(await blocking('document'), 'on the document').toBe(0);
      expect(await blocking('window'), 'on the window').toBe(0);
      expect(await blocking(`document.querySelector('[data-tabscene="active"] [aria-label^="Vormittag, "][aria-label$=" – bearbeiten"]')`), 'on the band').toBe(1);
    } finally {
      await cdp.detach();
    }
  });

  // A guard, no proof of the lag seen in Prüfung 1 (not reproduced): counter-checked without RangeAxis' takeover in onStart it
  // passes too – RNGH web sends an update with the activation. It holds that a move during the hold is never lost.
  test('R13-KD1-B7: a move during the hold reaches the line – once the hold activates the drag, line and pill stand at the finger at once', { tag: '@ipad' }, async ({ page }) => {
    await gotoReady(page, '/calendar');
    const bs = await bands(page);
    const ppm = (yOf(bs, 17 * 60) - yOf(bs, 13 * 60)) / 240;
    const z = await boxOf(zone(page, 'Ende von Nachmittagsschicht ziehen'));
    const from = { x: z.x + z.width - 12, y: yOf(bs, 17 * 60) };
    // at most 9 px – within RNGH web's touch slop (15 px) – before the 200-ms hold ends: about 11 min, the 15-min snap gives 17:15
    const dy = Math.min(9, 11 * ppm);
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      await page.waitForTimeout(120);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x, y: from.y + dy, id: 1 }] });
      // no further move: the activation alone must bring the place
      await expect(singlePill(page)).toHaveText('bis 17:15');
      expect(Math.abs((await lineY(page, '1')) - yOf(bs, 17 * 60 + 15)), 'the line on 17:15').toBeLessThanOrEqual(1);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await cdp.detach();
    }
    await expectRange(page, 'Nachmittagsschicht', '13:00', '17:15');
  });
});
