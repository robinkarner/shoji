// r12fs/fs3 (Auftrag runde12-feinschliff, Paket fs3; Robin N056 point 9, V291: „wenn man element von seite reinzieht und über
// zeitbereich hält muss es sich unten anschmieden aber das feld darf nicht komplett die den ganzen zeitbereichs des tags (inkl
// bestehnder tasks verdecken, das ist hässlich). außerdem bug zwischen ganztägig und den zeitbereichen darunter, spalten breite
// (pro tag) nicht gleich.“). The calendar's drop into a time range and its column widths:
// - A (FS-E8): over a time range the section shows only an outline (no fill) and a landing place one block high below its last
//   block; neither covers a block (elementsFromPoint at every block's middle), the new block lands as the section's last one on
//   the landing place (± 2 px), Strg+Z takes it back. Week (mouse 1440, mouse 1024, iPad touch holding the chip – r14-ks, before
//   at its grip –, phone touch in
//   the day view), the day view in two columns (the free cell beside the last block), a full section (the place at its bottom,
//   „+ n weitere“ counts on) and one block in the day view (Frühprüfung B1: the block steps into the left cell, the place stands
//   beside it, nothing jumps after the drop).
// - E: in the hour grid the drop's time window is translucent (its fill under 0.2, dashed edge) – a block below stays reachable.
// - B (V291-B): the dropped item is the last one without a clock time – also when its board key was the smallest.
// - C: with real (classic) scroll bars the day columns of date bar, all-day row and body are equally wide and stand on the same x
//   (± 0.5 px) in week, 3 days and day, time ranges and hours; a drop 4 px right of Sunday's line lands on Sunday.
// - No React render of the calendar's parts per drag frame (the drop renders: the counter case).

import { chromium, type Locator, type Page } from '@playwright/test';

import { boxOf, expect, fixClock, freezeDevServer, gotoReady, holdUntilLifted, installRenderCounter, mouseDrag, type Point, readRenderCount, startRenderCount, test, touchDrag } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const TRAY = ', Ablage';
const toast = (page: Page) => page.getByRole('alert');

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SectionInfo {
  day: number;
  name: string;
  rect: Rect;
  blocks: { id: string; label: string; rect: Rect }[];
  /** „+ n weitere“ stands (the section is full); n. */
  more: number;
  /**
   * Top and bottom of the day body's scroll viewport (the auto-scroll zones lie 60 px inside them); `lift`: where the lower zone
   * ends while an item is lifted – the „Löschen“ bar's top (r14-kl requirement 2, viewEndAbove), else the viewport's bottom.
   */
  grid: { top: number; bottom: number; lift: number };
}

/** Auto-scroll zones at the day body’s edges (AUTO_SCROLL: mouse 60, touch 80) plus a margin. */
const CLEAR_OF_EDGE = 92;

/** Sections of the visible page's day body: per day column (index) its time-range sections with their blocks. */
async function pageSections(page: Page): Promise<SectionInfo[]> {
  return page.evaluate(({ cur, scene }) => {
    const rectOf = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const pages = document.querySelectorAll(cur);
    const body = pages[pages.length - 1];
    let n = body as HTMLElement | null;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    const g = n?.getBoundingClientRect();
    const bottom = g?.bottom ?? innerHeight;
    // the bar is laid out at rest too (opacity 0): its top is where the lower auto-scroll zone ends while an item is lifted
    const bar = document.querySelector(`${scene} [data-deletebar]`)?.getBoundingClientRect();
    const grid = { top: g?.top ?? 0, bottom, lift: bar && bar.height > 0 && bar.top < bottom ? bar.top : bottom };
    const out: SectionInfo[] = [];
    [...(body?.children ?? [])].forEach((column, day) => {
      for (const section of column.children) {
        const name = section.getAttribute('aria-label');
        if (!name || name.includes(',')) continue;
        const blocks = [...section.querySelectorAll('[data-itemid]')].map((b) => ({ id: b.getAttribute('data-itemid')!, label: b.getAttribute('aria-label') ?? '', rect: rectOf(b) }));
        const moreLabel = [...section.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') ?? '').find((l) => / weitere in /.test(l));
        out.push({ day, name, rect: rectOf(section), blocks, more: moreLabel ? Number(moreLabel.split(' ')[0]) : 0, grid });
      }
    });
    return out;
  }, { cur: CUR, scene: SCENE });
}

/** The shown landing place and section outline (opacity > 0.5), with the outline's fill. */
async function shownMarks(page: Page): Promise<{ dock: Rect | null; outline: (Rect & { fill: string }) | null; over: boolean }> {
  return page.evaluate((scene) => {
    const shown = (sel: string) => [...document.querySelectorAll(`${scene} ${sel}`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5) ?? null;
    const rectOf = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const d = shown('[data-caldock]');
    const o = shown('[data-calsection]');
    // r13-kd2: a place over the blocks (a full section) is drawn above them as an outline (data-caldockover)
    return { dock: d ? rectOf(d) : null, outline: o ? { ...rectOf(o), fill: getComputedStyle(o).backgroundColor } : null, over: !!d?.hasAttribute('data-caldockover') };
  }, SCENE);
}

/** For each rectangle: does elementsFromPoint at its middle reach the block itself first (the dragged ghost aside)? */
async function blocksReachable(page: Page, blocks: { id: string; rect: Rect }[]): Promise<string[]> {
  return page.evaluate(
    (list) =>
      list
        .filter(({ id, rect }) => {
          const hits = document.elementsFromPoint(rect.x + rect.w / 2, rect.y + rect.h / 2).filter((e) => !e.closest('[data-dragghost]'));
          return !hits[0] || hits[0].closest('[data-itemid]')?.getAttribute('data-itemid') !== id;
        })
        .map(({ id }) => id),
    blocks,
  );
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const bottomOf = (r: Rect) => r.y + r.h;

/** A tray chip fully in view (by its item id – titles repeat in the seed); with the press point (mouse and finger alike). */
async function trayChip(page: Page, touch: boolean): Promise<{ id: string; chip: Locator; press: Point }> {
  // r14-ka2 (E15, L-78): where the tray is the drawer (1024, the iPad upright, the phone) its handle opens it first – the chip
  // drawn out of it lets it glide away, the drag goes on into the grid
  await openDrawer(page, touch);
  const ids = await page.locator(`${SCENE} [data-itemid][aria-label$="${TRAY}"]`).evaluateAll((els) =>
    els
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 20 && r.top >= 60 && r.bottom <= innerHeight - 4;
      })
      .map((e) => e.getAttribute('data-itemid') ?? ''),
  );
  if (!ids[0]) throw new Error('kein Ablage-Chip im Bild');
  const chip = page.locator(`${SCENE} [data-itemid="${ids[0]}"][aria-label$="${TRAY}"]`);
  const box = await boxOf(chip);
  // r14-ks (E22, L-78): the finger holds the chip where the mouse grabs it – no grip any more (before its grip at the touch)
  const press = { x: box.x + Math.min(30, box.width / 2), y: box.y + box.height / 2 };
  return { id: ids[0], chip, press };
}

async function centerOf(loc: Locator): Promise<Point> {
  const b = await boxOf(loc);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A section of the visible page with blocks and room (no „+ n weitere“), in view; the one with the most blocks. */
async function roomySection(page: Page, minBlocks = 1): Promise<SectionInfo> {
  const list = (await pageSections(page)).filter((s) => s.more === 0 && s.blocks.length >= minBlocks && reachable(s));
  // room below the last block for one more (26 px + gaps) – else it is the full case
  const roomy = list.filter((s) => bottomOf(s.rect) - Math.max(...s.blocks.map((b) => bottomOf(b.rect))) >= 36);
  roomy.sort((a, b) => b.blocks.length - a.blocks.length);
  if (!roomy.length) {
    // what there was (Nachbesserung r14-gf7: the sections end above the floating pair's room – a failing setup names the sections)
    const seen = list.map((s) => `${s.name}: ${s.blocks.length} Blöcke, ${Math.round(bottomOf(s.rect) - Math.max(...s.blocks.map((b) => bottomOf(b.rect))))} px frei`).join('; ');
    throw new Error(`kein Zeitbereich mit ${minBlocks}+ Blöcken und Platz im Bild (${seen || 'keiner im Bild'})`);
  }
  return roomy[0];
}

/** One more block from the tray into `section` (setup): dropped, landed, the ghost gone – the next drag can lift. */
async function fillDrop(page: Page, section: SectionInfo, touch = false): Promise<void> {
  const { id, press } = await trayChip(page, touch);
  if (touch) await touchDrag(page, press, pointIn(section), { steps: 16, hold: true });
  else await mouseDrag(page, press, pointIn(section), { steps: 16 });
  // the chip leaves the tray (in a full section the block itself may stand behind „+ n weitere“)
  await expect(page.locator(`${SCENE} [data-itemid="${id}"][aria-label$="${TRAY}"]`)).toHaveCount(0);
  await settled(page);
}

/** The drag has ended: the ghost is gone (after the landing; a press during it would not lift). */
async function settled(page: Page): Promise<void> {
  await expect(page.locator('[data-dragghost]')).toHaveCount(0);
}

/**
 * Drag (mouse or finger) from `from` to `to`, over `via` first if given; `during` runs before the release. The phone's tray
 * chips start at the left edge: their way runs along the tray row first, else it would cross the edge zone over the time axis
 * and page to the day before (the edge dwell, KAL R11).
 */
async function drag(page: Page, touch: boolean, from: Point, to: Point, during: () => Promise<void>, via?: Point): Promise<void> {
  if (!via) {
    // r14-ks (E22): the finger holds until the chip or block has lifted (no grip that lifted at once)
    if (touch) await touchDrag(page, from, to, { steps: 24, hold: true, during });
    else await mouseDrag(page, from, to, { steps: 24, during });
    return;
  }
  const legs: [Point, Point][] = [
    [from, via],
    [via, to],
  ];
  const cdp = touch ? await page.context().newCDPSession(page) : null;
  try {
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
      // r14-ks (E22): the hold lifts the chip (no grip)
      expect(await holdUntilLifted(page), 'the hold lifts the chip').toBe(true);
    } else {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
    }
    for (const [a, b] of legs) {
      for (let i = 1; i <= 12; i++) {
        const x = a.x + ((b.x - a.x) * i) / 12;
        const y = a.y + ((b.y - a.y) * i) / 12;
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
        else await page.mouse.move(x, y);
        await page.waitForTimeout(16);
      }
    }
    await during();
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    else await page.mouse.up();
  } finally {
    await cdp?.detach();
  }
}

/**
 * The y band of a section the pointer may take: inside it and clear of the auto-scroll zones of the day body. Nacharbeit Los 1.0.2-A
 * (L-78, after r14-kl requirement 2): while an item is lifted the lower zone sits right above the „Löschen“ bar (`grid.lift`) – a
 * pointer held below `lift − CLEAR_OF_EDGE` scrolled the body after 150 ms (only a slow run read the marks that late: flaky).
 */
function band(section: SectionInfo): { top: number; bottom: number } {
  return { top: Math.max(section.rect.y + 4, section.grid.top + CLEAR_OF_EDGE), bottom: Math.min(bottomOf(section.rect) - 8, section.grid.bottom - CLEAR_OF_EDGE, section.grid.lift - CLEAR_OF_EDGE) };
}

/** The section lies fully in the day body's view and a pointer can stand in it without an auto-scroll. */
function reachable(section: SectionInfo): boolean {
  const b = band(section);
  return section.rect.y >= section.grid.top - 0.5 && bottomOf(section.rect) <= section.grid.lift + 0.5 && b.bottom - b.top >= 4;
}

/** The target point in a section: as low as its band allows, so the ghost under the pointer lies below its blocks if it can. */
function pointIn(section: SectionInfo): Point {
  return { x: section.rect.x + section.rect.w / 2, y: band(section).bottom };
}

/**
 * The drop into a time range (Frühprüfung a, b): while held, the landing place lies below the section's last block, inside the
 * section, at most 30 px high, over no block, the outline has no fill and every block is reached at its middle; after the
 * release the new block is the section's last one on the landing place (± 2 px); Strg+Z puts the chip back.
 */
async function dropIntoRange(page: Page, touch: boolean, section: SectionInfo, alongTray = false): Promise<void> {
  const { id, chip, press } = await trayChip(page, touch);
  const lastBottom = Math.max(...section.blocks.map((b) => bottomOf(b.rect)));
  let dock: Rect | null = null;
  const to = pointIn(section);
  await drag(page, touch, press, to, async () => {
    await expect.poll(async () => (await shownMarks(page)).dock, 'the landing place shows').not.toBeNull();
    const marks = await shownMarks(page);
    dock = marks.dock!;
    expect(marks.outline, 'the section outline shows').not.toBeNull();
    expect(marks.outline!.fill, 'the outline has no fill').toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    // r13-kd2: as tall as the chip will stand there (from the lift on; before: always one line, 26 px – checked after the drop)
    expect(dock.h, 'landing place at least one block high').toBeGreaterThanOrEqual(26 - 0.5);
    expect(dock.y, 'landing place below the last block').toBeGreaterThanOrEqual(lastBottom - 0.5);
    expect(dock.x).toBeGreaterThanOrEqual(section.rect.x - 0.5);
    expect(bottomOf(dock), 'landing place inside the section').toBeLessThanOrEqual(bottomOf(section.rect) + 0.5);
    for (const b of section.blocks) expect(overlaps(dock, b.rect), `landing place over ${b.label}`).toBe(false);
    // r13-kd6b (KD-E11 B, requirement 3): on the way in the neighbours make room at the index under the finger (entered from
    // above: first at the top) and close up again below the last block – reached once they rest there
    await expect.poll(() => blocksReachable(page, section.blocks), { message: 'blocks covered by a mark', timeout: 2000 }).toEqual([]);
  }, alongTray ? { x: to.x, y: press.y } : undefined);
  await expect(toast(page)).toContainText('In Zeitbereich gelegt');
  await expect(chip).toHaveCount(0);
  const placed = async () => (await pageSections(page)).find((s) => s.day === section.day && s.name === section.name);
  await expect.poll(async () => (await placed())?.blocks.some((b) => b.id === id), 'the block stands in the section').toBe(true);
  const after = (await placed())!;
  const mine = after.blocks.find((b) => b.id === id)!;
  const others = after.blocks.filter((b) => b !== mine);
  expect(others.every((b) => b.rect.y < mine.rect.y - 0.5 || (Math.abs(b.rect.y - mine.rect.y) <= 0.5 && b.rect.x < mine.rect.x)), 'the new block is the last one').toBe(true);
  expect(Math.abs(mine.rect.y - dock!.y), `top on the landing place (${mine.rect.y} vs ${dock!.y})`).toBeLessThanOrEqual(2);
  expect(Math.abs(mine.rect.x - dock!.x), `left on the landing place (${mine.rect.x} vs ${dock!.x})`).toBeLessThanOrEqual(2);
  expect(Math.abs(mine.rect.h - dock!.h), `as tall as the landing place (${mine.rect.h} vs ${dock!.h})`).toBeLessThanOrEqual(1);
  await page.keyboard.press('Control+z');
  await expect(toast(page)).toContainText('Rückgängig: In Zeitbereich gelegt');
  // r14-ka2 (E15): the drawer stayed shut after the drag – it is opened to see the chip back in the tray
  await openDrawer(page, touch);
  await expect(chip).toHaveCount(1);
}

/** r14-ka2 (E15, L-78): where the tray is a closed drawer its handle opens it (beside, the bar shows its chips anyway). */
async function openDrawer(page: Page, touch: boolean): Promise<void> {
  if ((await page.locator(`${SCENE} [data-caldrawer="closed"]`).count()) === 0) return;
  const handle = page.locator(SCENE).getByRole('button', { name: /^Ablage ausklappen · \d+ offen$/ }).filter({ visible: true }).first();
  if (touch) await handle.tap();
  else await handle.click();
  await expect(page.locator(`${SCENE} [data-caldrawer="open"]`)).toHaveCount(1);
  await page.waitForTimeout(400);
}

/**
 * The day view in two columns (Frühprüfung, two columns from 468 px): a section with two blocks or more (filled from the tray if
 * the day has none); the landing place is the free cell beside the last block (odd count) or the next row on the left (even),
 * over no block; the new block lands there (± 2 px).
 */
async function twoColumns(page: Page, touch: boolean): Promise<void> {
  await gotoReady(page, '/calendar');
  await page.getByRole('button', { name: 'Tag', exact: true }).click();
  // the day view stands: one column on the visible page, its width settled
  await expect.poll(async () => new Set((await pageSections(page)).map((s) => s.day)).size).toBe(1);
  await page.waitForTimeout(500);
  let target = (await pageSections(page)).filter((s) => s.blocks.length >= 2 && s.more === 0 && reachable(s)).sort((a, b) => b.blocks.length - a.blocks.length)[0];
  if (!target) {
    const base = await roomySection(page, 0);
    for (let i = base.blocks.length; i < 2; i++) await fillDrop(page, base, touch);
    target = (await pageSections(page)).find((s) => s.day === base.day && s.name === base.name)!;
  }
  const xs = new Set(target.blocks.map((b) => Math.round(b.rect.x)));
  expect(xs.size, 'two columns in the day view').toBe(2);
  const odd = target.blocks.length % 2 === 1;
  const { press } = await trayChip(page, touch);
  let dock: Rect | null = null;
  await drag(page, touch, press, pointIn(target), async () => {
    await expect.poll(async () => (await shownMarks(page)).dock).not.toBeNull();
    dock = (await shownMarks(page)).dock!;
    const last = target.blocks[target.blocks.length - 1].rect;
    if (odd) {
      expect(Math.abs(dock.y - last.y), 'odd count: beside the last block').toBeLessThanOrEqual(1);
      expect(dock.x, 'in the right column').toBeGreaterThan(last.x + last.w);
    } else {
      expect(dock.y, 'even count: the next row').toBeGreaterThanOrEqual(bottomOf(last) - 0.5);
      expect(Math.abs(dock.x - Math.min(...target.blocks.map((b) => b.rect.x))), 'in the left column').toBeLessThanOrEqual(1);
    }
    for (const b of target.blocks) expect(overlaps(dock, b.rect), `landing place over ${b.label}`).toBe(false);
    // Nacharbeit Los 1.0.2-A (L-78, as dropIntoRange since r13-kd6b): on the way in the neighbours make room at the index under the
    // pointer (passing the timed block, the item stood before „App-Konzept“) and close up again below the last block – reached once
    // they rest there (a slow run read them mid-spring: flaky)
    await expect.poll(() => blocksReachable(page, target.blocks), { message: 'blocks covered by a mark', timeout: 2000 }).toEqual([]);
  });
  await expect(toast(page)).toContainText('In Zeitbereich gelegt');
  await expect
    .poll(async () => {
      const s = (await pageSections(page)).find((x) => x.day === target.day && x.name === target.name)!;
      const mine = s.blocks.find((b) => !target.blocks.some((o) => o.id === b.id));
      return mine ? Math.max(Math.abs(mine.rect.y - dock!.y), Math.abs(mine.rect.x - dock!.x)) : 99;
    }, 'the new block on the landing place (± 2 px)')
    .toBeLessThanOrEqual(2);
}

/**
 * A full section (Frühprüfung): in a low window a section filled from the tray until „+ n weitere“ stands; the landing place lies
 * at its bottom, since r13-kd2 (CAL-02 reading C) one block high as an outline over the last line that hides nothing (before:
 * 12–26 px below the last visible block); after the drop „+ n weitere“ counts one more, and opened the new block is the last one.
 */
async function fullSection(page: Page, touch: boolean, height = 560): Promise<void> {
  // a low window: the sections are short, a few blocks fill one
  await page.setViewportSize({ width: page.viewportSize()!.width, height });
  await gotoReady(page, '/calendar');
  let full = (await pageSections(page)).find((s) => s.more > 0 && reachable(s));
  if (!full) {
    const base = await roomySection(page, 0);
    for (let i = 0; i < 8 && !full; i++) {
      await fillDrop(page, base, touch);
      full = (await pageSections(page)).find((s) => s.day === base.day && s.name === base.name && s.more > 0);
    }
  }
  expect(full, 'a full section').toBeDefined();
  const { id, press } = await trayChip(page, touch);
  await drag(page, touch, press, pointIn(full!), async () => {
    await expect.poll(async () => (await shownMarks(page)).dock).not.toBeNull();
    const { dock, over } = await shownMarks(page);
    // r13-kd2 (CAL-02 reading C, changed on purpose): one block high at the bottom, an outline over the last line („+ n weitere“,
    // the last row) that hides nothing – before: a 12–26 px strip below the last visible block
    expect(dock!.h, 'at least one block high').toBeGreaterThanOrEqual(26 - 0.5);
    expect(Math.abs(bottomOf(dock!) - (bottomOf(full!.rect) - 4)), 'at the bottom of the section').toBeLessThanOrEqual(1);
    // over the last line it is the outline above the blocks; with room below „+ n weitere“ it stands there and covers nothing
    if (!over) for (const b of full!.blocks) expect(overlaps(dock!, b.rect), `landing place over ${b.label}`).toBe(false);
    // Nacharbeit Los 1.0.2-A (as dropIntoRange since r13-kd6b): the neighbours close up again below the last block – reached once
    // they rest there
    await expect.poll(() => blocksReachable(page, full!.blocks), { message: 'every block reached at its middle', timeout: 2000 }).toEqual([]);
  });
  await expect(toast(page)).toContainText('In Zeitbereich gelegt');
  await expect.poll(async () => (await pageSections(page)).find((s) => s.day === full!.day && s.name === full!.name)?.more).toBe(full!.more + 1);
  // the finger taps „+ n weitere“ at the touch (Nachbesserung r14-ka1, R14-KA1-B2: a mouse click right after the touch drag is a
  // compatibility event to the geisterklick shield, which now sees the drag's end at its pointerup – and swallows it)
  // R14-KA1-B10, R14-KA2-B9: the drop rests first (ghost gone), the finger presses and lets go over CDP as a person does (L-42),
  // and the opened section is polled – read once right after the tap it was still closed under load
  await settled(page);
  const more = page.locator(CUR).getByRole('button', { name: `${full!.more + 1} weitere in ${full!.name} zeigen` }).nth(0);
  if (touch) await fingerTap(page, await centerOf(more));
  else await more.click();
  await expect
    .poll(async () => (await pageSections(page)).find((s) => s.day === full!.day && s.name === full!.name)?.blocks.at(-1)?.id, { message: 'opened, the new block is the last' })
    .toBe(id);
}

/** A finger's tap over CDP: down, held 60 ms, up without moving (a tap as a person gives it, not Playwright's instant tap). */
async function fingerTap(page: Page, at: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/**
 * One block in the day view (Frühprüfung FS3-ZIEHEN-KALENDER-B1, G6 „Landung genau auf die Vorschau“): one column today, two
 * after the drop. While the target holds, the block narrows to the left cell and the landing place stands in the right one, at
 * its top, over no block; after the release the new block stands on the place and the old one where it stood while held
 * (± 2 px, nothing jumps); Strg+Z gives the block its full width back.
 */
async function oneBlockSplit(page: Page, touch: boolean): Promise<void> {
  await gotoReady(page, '/calendar');
  await page.getByRole('button', { name: 'Tag', exact: true }).click();
  await expect.poll(async () => new Set((await pageSections(page)).map((s) => s.day)).size).toBe(1);
  await page.waitForTimeout(500);
  let target = (await pageSections(page)).find((s) => s.blocks.length === 1 && s.more === 0 && reachable(s));
  if (!target) {
    const base = (await pageSections(page)).find((s) => s.blocks.length === 0 && reachable(s));
    expect(base, 'an empty time range in the day view').toBeDefined();
    await fillDrop(page, base!, touch);
    target = (await pageSections(page)).find((s) => s.day === base!.day && s.name === base!.name)!;
  }
  expect(target.blocks, 'one block in the section').toHaveLength(1);
  const one = target.blocks[0];
  const blockNow = async () => (await pageSections(page)).find((s) => s.day === target!.day && s.name === target!.name)!.blocks.find((b) => b.id === one.id)!.rect;
  const { press } = await trayChip(page, touch);
  let dock: Rect | null = null;
  let held: Rect | null = null;
  await drag(page, touch, press, pointIn(target), async () => {
    await expect.poll(async () => (await shownMarks(page)).dock, 'the landing place shows').not.toBeNull();
    dock = (await shownMarks(page)).dock!;
    // the block steps aside with a spring: its final width is the place's
    await expect.poll(async () => Math.abs((await blockNow()).w - dock!.w), 'the block narrows to the left cell').toBeLessThanOrEqual(1);
    held = await blockNow();
    expect(Math.abs(dock.y - held.y), 'the place beside the block, at its top').toBeLessThanOrEqual(1);
    expect(dock.x, 'the place right of the block').toBeGreaterThanOrEqual(held.x + held.w + 2);
    expect(overlaps(dock, held), 'landing place over the block').toBe(false);
    expect(await blocksReachable(page, [{ id: one.id, rect: held }]), 'the block is covered').toEqual([]);
  });
  await expect(toast(page)).toContainText('In Zeitbereich gelegt');
  await expect
    .poll(async () => {
      const s = (await pageSections(page)).find((x) => x.day === target!.day && x.name === target!.name)!;
      const mine = s.blocks.find((b) => b.id !== one.id);
      const old = s.blocks.find((b) => b.id === one.id)!;
      if (!mine) return 99;
      return Math.max(Math.abs(mine.rect.y - dock!.y), Math.abs(mine.rect.x - dock!.x), Math.abs(mine.rect.w - dock!.w), Math.abs(old.rect.x - held!.x), Math.abs(old.rect.y - held!.y), Math.abs(old.rect.w - held!.w));
    }, 'the new block on the place, the old one where it stood while held (nothing jumps)')
    .toBeLessThanOrEqual(2);
  await page.keyboard.press('Control+z');
  await expect(toast(page)).toContainText('Rückgängig: In Zeitbereich gelegt');
  await expect.poll(async () => (await blockNow()).w, 'alone again: full width').toBeGreaterThan(held!.w * 1.5);
}

/** The hour grid's time window while held: shown, its rectangle, the outer fill and the effective alpha of its inner fill. */
async function snapWindow(page: Page): Promise<{ rect: Rect; outerFill: string; fillAlpha: number } | null> {
  return page.evaluate((scene) => {
    const el = [...document.querySelectorAll(`${scene} [data-calsnap]`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const fill = el.firstElementChild;
    const alphaOf = (c: string) => {
      const m = /rgba?\(([^)]+)\)/.exec(c);
      if (!m) return c === 'transparent' ? 0 : 1;
      const parts = m[1].split(',').map((p) => Number(p.trim()));
      return parts.length > 3 ? parts[3] : 1;
    };
    const fillAlpha = fill ? alphaOf(getComputedStyle(fill).backgroundColor) * Number(getComputedStyle(fill).opacity) : 0;
    return { rect: { x: r.left, y: r.top, w: r.width, h: r.height }, outerFill: getComputedStyle(el).backgroundColor, fillAlpha };
  }, SCENE);
}

// ---------------------------------------------------------------------------------------------------------------------------
// A, B: landing place and order
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('r12fs/fs3 · Kalender: Landeplatz im Zeitbereich (Maus 1440)', { tag: ['@desktop', '@kalender'] }, () => {
  test('Woche: Umriss ohne Füllung, Landeplatz unter dem letzten Block, kein Block verdeckt; der neue Block landet dort als letzter; Strg+Z', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await dropIntoRange(page, false, await roomySection(page));
  });

  test('Tagesansicht in zwei Spalten: der Landeplatz ist die freie Zelle neben bzw. unter dem letzten Block; dort landet der neue Block', async ({ page }) => {
    await twoColumns(page, false);
  });

  test('voller Abschnitt: Landeplatz am unteren Rand, kein Block verdeckt; „+ n weitere“ zählt eins mehr, aufgeklappt steht der Block zuletzt', async ({ page }) => {
    await fullSection(page, false);
  });

  test('Tagesansicht, ein Block (B1): der Block rückt in die linke Zelle, der Landeplatz steht rechts daneben; dort landet der neue Block, nichts springt; Strg+Z', async ({ page }) => {
    await oneBlockSplit(page, false);
  });

  test('Reihenfolge (V291-B): ein Block aus einem anderen Tag landet als letzter ohne Uhrzeit, auch mit kleinerem Board-Schlüssel', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const timed = (label: string) => /\d\d:\d\d–\d\d:\d\d/.test(label);
    const all = (await pageSections(page)).filter(reachable);
    // target: a roomy section with untimed blocks; source: the first untimed block of the same range on another day
    const target = all.filter((s) => s.more === 0 && s.blocks.some((b) => !timed(b.label)) && bottomOf(s.rect) - Math.max(...s.blocks.map((b) => bottomOf(b.rect))) >= 36);
    let pair: { from: SectionInfo; to: SectionInfo } | null = null;
    for (const to of target) {
      const from = all.find((s) => s.name === to.name && s.day !== to.day && s.blocks.some((b) => !timed(b.label)));
      if (from) {
        pair = { from, to };
        break;
      }
    }
    expect(pair, 'two days with untimed blocks in the same range').not.toBeNull();
    const block = pair!.from.blocks.find((b) => !timed(b.label))!;
    await mouseDrag(page, { x: block.rect.x + 16, y: block.rect.y + block.rect.h / 2 }, pointIn(pair!.to), { steps: 20 });
    await expect(toast(page)).toContainText('In Zeitbereich gelegt');
    const moved = (await pageSections(page)).find((s) => s.day === pair!.to.day && s.name === pair!.to.name)!;
    expect(moved.blocks.map((b) => b.id), `${block.label} is the last one`).toEqual([...pair!.to.blocks.map((b) => b.id), block.id]);
    await page.keyboard.press('Control+z');
    await expect(toast(page)).toContainText('Rückgängig: In Zeitbereich gelegt');
  });
});

test.describe('r12fs/fs3 · Kalender: Landeplatz im Zeitbereich (Maus 1024)', { tag: ['@tablet', '@kalender'] }, () => {
  test('Woche: Landeplatz unter dem letzten Block, kein Block verdeckt; der neue Block landet dort als letzter; Strg+Z', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await dropIntoRange(page, false, await roomySection(page));
  });

  test('Tagesansicht in zwei Spalten: Landeplatz in der freien Zelle, dort landet der neue Block', async ({ page }) => {
    await twoColumns(page, false);
  });

  test('voller Abschnitt: Landeplatz am unteren Rand, kein Block verdeckt, aufgeklappt steht der Block zuletzt', async ({ page }) => {
    // Nacharbeit Los 1.0.2-A (L-78, after r14-kl): the band clear of the zone above the „Löschen“ bar (band) – at 560 no section lay
    // there; at 670–700 Friday's „Nachmittagsschicht“ of the seed is full and reachable (measured 2026-11-20), 680 in the middle
    await fullSection(page, false, 680);
  });

  test('Tagesansicht, ein Block (B1): Landeplatz rechts neben dem Block, der Block rückt nach links; nichts springt nach dem Drop', async ({ page }) => {
    await oneBlockSplit(page, false);
  });
});

test.describe('r12fs/fs3 · Kalender: Landeplatz im Zeitbereich (iPad 820, Finger am Chip)', { tag: ['@ipad', '@kalender'] }, () => {
  test('Woche: Landeplatz unter dem letzten Block, kein Block verdeckt; der neue Block landet dort als letzter; Strg+Z', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await dropIntoRange(page, true, await roomySection(page));
  });

  // Nachbesserung r14-ks (R14-KS-B3, before R14-KS-B1 with test.fixme): the chip held in the tray beside the day view (x 46) crossed
  // the left edge zone (the time axis, x 232–324) on its way into the day in five steps of 21 px – at 70–80 ms a step (the chip's
  // touchmove listener of r14-ks makes each CDP step wait for the page) 350 ms and more, and the calendar paged to the day before
  // under the finger: the landing place lay in Thursday's empty section (y 582) instead of below Friday's blocks (628). Passing a
  // zone towards the grid is no dwelling now (core edgePassStep); the case runs as before the package
  test('Tagesansicht in zwei Spalten: Landeplatz in der freien Zelle, dort landet der neue Block', async ({ page }) => {
    await twoColumns(page, true);
  });

  test('voller Abschnitt: Landeplatz am unteren Rand, kein Block verdeckt, aufgeklappt steht der Block zuletzt', async ({ page }) => {
    // the tray row above the grid takes more room at the iPad: a little taller than at the desktop. r13-gk2 (N187, SPEZ §4.2 A7):
    // the calendar's head is 61 px at the touch (before 58) – the window 4 px taller keeps the sections as high as this case
    // was laid out for (at 760 no section of the seed filled before the tray ran out of chips). Nacharbeit Los 1.0.2-A (L-78, after
    // r14-kl): the band clear of the zone above the „Löschen“ bar (band) – at 690–700 Friday's „Nachmittagsschicht“ of the seed is
    // full and reachable (measured 2026-11-20; at 764 the tray ran out of chips filling another), 696 in the middle
    await fullSection(page, true, 696);
  });

  // R14-KS-B3 (as above): the block was not found in its section – the calendar had paged to the day before under the finger
  test('Tagesansicht, ein Block (B1): Landeplatz rechts neben dem Block, der Block rückt nach links; nichts springt nach dem Drop', async ({ page }) => {
    await oneBlockSplit(page, true);
  });
});

test.describe('r12fs/fs3 · Kalender: Landeplatz im Zeitbereich (Handy 390, Finger am Chip)', { tag: ['@mobile', '@kalender'] }, () => {
  // G13: the phone's day view lays out its sections with rangeSections too and drops into them with a landing place
  test('Tag: Landeplatz unter dem letzten Block, kein Block verdeckt; der neue Block landet dort als letzter; Strg+Z', async ({ page }) => {
    await gotoReady(page, '/calendar');
    // r14-ka1 (E14; L-78): the phone starts with three days – the case is the day view
    await page.locator(SCENE).getByRole('button', { name: 'Tag', exact: true }).tap();
    await expect(page.locator(`${SCENE} [data-calpage="current"]`).first().locator(':scope > *')).toHaveCount(1);
    // the tray row is folded at the phone: open it (r14-ks: its chips lift by the hold, no grip)
    const fold = await centerOf(page.getByRole('button', { name: 'Ablage ausklappen' }));
    await page.touchscreen.tap(fold.x, fold.y);
    await expect(page.locator(`${SCENE} [data-itemid][aria-label$="${TRAY}"]`).first()).toBeVisible();
    await page.waitForTimeout(400);
    await dropIntoRange(page, true, await roomySection(page), true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// E: the hour grid's time window
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('r12fs/fs3 · Kalender: Zeitfenster im Stundenraster (Maus 1440)', { tag: ['@desktop', '@kalender'] }, () => {
  test('über einem Termin: das Zeitfenster ist durchscheinend (Füllung unter 0,2, gestrichelter Rand), der Termin darunter bleibt erreichbar; Strg+Z', async ({ page }) => {
    await gotoReady(page, '/calendar');
    const hours = page.getByRole('button', { name: 'Stunden anzeigen' }).first();
    if (await hours.count()) await hours.click();
    await page.waitForTimeout(500);
    // a block of the visible page whose part in view has its middle clear of the day body's auto-scroll zones (the seed's
    // blocks are tall: a time range shows as its span); its rectangle = the part in view
    const block = await page.evaluate(({ cur, edge }) => {
      const pages = document.querySelectorAll(cur);
      const body = pages[pages.length - 1];
      let n = body as HTMLElement | null;
      while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
      const g = n!.getBoundingClientRect();
      for (const el of body.querySelectorAll('[data-itemid]')) {
        const b = el.getBoundingClientRect();
        const top = Math.max(b.top, g.top);
        const bottom = Math.min(b.bottom, g.bottom);
        const mid = (top + bottom) / 2;
        if (bottom - top >= 30 && b.width >= 60 && mid >= g.top + edge && mid <= g.bottom - edge) return { id: el.getAttribute('data-itemid')!, rect: { x: b.left, y: top, w: b.width, h: bottom - top } };
      }
      return null;
    }, { cur: CUR, edge: CLEAR_OF_EDGE });
    expect(block, 'a timed block in view').not.toBeNull();
    const { press } = await trayChip(page, false);
    await mouseDrag(page, press, { x: block!.rect.x + block!.rect.w / 2, y: block!.rect.y + block!.rect.h / 2 }, {
      steps: 24,
      during: async () => {
        await expect.poll(async () => (await snapWindow(page)) !== null, 'the time window shows').toBe(true);
        const snap = (await snapWindow(page))!;
        expect(overlaps(snap.rect, block!.rect), 'the window lies over the block').toBe(true);
        expect(snap.outerFill, 'no opaque fill on the window').toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
        expect(snap.fillAlpha, 'the window has a fill').toBeGreaterThan(0);
        expect(snap.fillAlpha, 'the fill stays translucent').toBeLessThan(0.2);
        expect(await blocksReachable(page, [block!]), 'the block under the window').toEqual([]);
      },
    });
    await expect(toast(page)).toContainText('Uhrzeit gesetzt');
    await page.keyboard.press('Control+z');
    await expect(toast(page)).toContainText('Rückgängig: Uhrzeit gesetzt');
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// No render per drag frame
// ---------------------------------------------------------------------------------------------------------------------------

test.describe('r12fs/fs3 · Kalender: kein React-Render je Drag-Frame (Maus 1440)', { tag: ['@desktop', '@kalender'] }, () => {
  test('über Zeitbereiche mehrerer Tage: Kalender, Spalten, Blöcke, Ablage-Chips und Marken rendern nicht; der Drop rendert (Gegenfall)', async ({ page }) => {
    const names = ['Calendar', 'Body', 'Block', 'AllDay', 'Header', 'TrayChipImpl', 'TargetMarks', 'HoverWash'];
    await installRenderCounter(page, names);
    await gotoReady(page, '/calendar');
    const sections = await pageSections(page);
    const a = await roomySection(page);
    const b = sections.find((s) => s.name !== a.name && s.day !== a.day && reachable(s))!;
    const { press } = await trayChip(page, false);
    await page.mouse.move(press.x, press.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(press.x + i * 4, press.y + i * 3);
      await page.waitForTimeout(16);
    }
    // the lift renders (ghost, dimmed source) – count from here on
    await page.waitForTimeout(300);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    const path: Point[] = [pointIn(a), { x: pointIn(a).x, y: band(a).top }, pointIn(b), { x: pointIn(b).x, y: band(b).top }, pointIn(a)];
    let from = { x: press.x + 24, y: press.y + 18 };
    for (const to of path) {
      for (let i = 1; i <= 12; i++) {
        await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
        await page.waitForTimeout(16);
      }
      from = to;
    }
    await expect.poll(async () => (await shownMarks(page)).dock, 'a landing place shows').not.toBeNull();
    const counts = await readRenderCount(page);
    expect(counts, `renders while dragging ${JSON.stringify(counts)}`).toEqual({ ...Object.fromEntries(names.map((n) => [n, 0])), commits: counts.commits });
    await page.mouse.up();
    await expect(toast(page)).toContainText('In Zeitbereich gelegt');
    await expect.poll(async () => (await readRenderCount(page)).Body, 'the drop renders the day column').toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------
// C: column widths with real scroll bars
// ---------------------------------------------------------------------------------------------------------------------------

/** Left edge and width of the day columns in date bar, all-day row and body of the visible page. */
async function columnRows(page: Page): Promise<{ bar: number; rows: Rect[][] }> {
  return page.evaluate((cur) => {
    const pages = [...document.querySelectorAll(cur)];
    const rows = pages.map((p) => [...p.children].map((c) => {
      const r = c.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }));
    let n = pages[2] as HTMLElement | null;
    while (n && !/(auto|scroll)/.test(getComputedStyle(n).overflowY)) n = n.parentElement;
    return { bar: n ? n.offsetWidth - n.clientWidth : 0, rows };
  }, CUR);
}

test.describe('r12fs/fs3 · Kalender: Spaltenbreite mit klassischen Scrollbalken (Windows-Chrome), Maus 1440', { tag: ['@desktop', '@kalender'] }, () => {
  // Playwright hides the scroll bars by default (--hide-scrollbars); Robin's Chrome on Windows draws 15-px bars inside the area.
  // A launch option cannot change inside a describe (it forces a new worker): the test starts its own Chrome with the bars.
  test('Woche, 3 Tage und Tag, Zeitbereiche und Stunden: Kopf, Ganztägig und Körper ±0,5 px; ein Drop 4 px rechts der Sonntagslinie landet am Sonntag', async ({ baseURL }) => {
    const own = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
    const errors: string[] = [];
    try {
      const context = await own.newContext({ viewport: { width: 1440, height: 900 }, locale: 'de-AT', timezoneId: 'Europe/Vienna', baseURL });
      const page = await context.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      page.on('pageerror', (e) => errors.push(e.message));
      await freezeDevServer(page);
      await fixClock(page);
      await gotoReady(page, '/calendar');
      const probe = await columnRows(page);
      // a Chrome with overlay bars has nothing to show: reported as skipped, not as passed
      test.skip(probe.bar === 0, 'overlay scroll bars: the columns cannot differ');
      for (const view of ['Woche', '3 Tage', 'Tag']) {
        await page.getByRole('button', { name: view, exact: true }).click();
        for (const mode of ['Zeitbereiche', 'Stunden']) {
          const toggle = page.getByRole('button', { name: `${mode} anzeigen`, exact: true });
          if (await toggle.count()) await toggle.first().click();
          await page.waitForTimeout(700);
          const { bar, rows } = await columnRows(page);
          expect(bar, `${view}/${mode}: a classic bar`).toBeGreaterThan(0);
          const [head, allDay, body] = rows;
          expect(body.length, `${view}/${mode}: columns`).toBe(head.length);
          for (let i = 0; i < head.length; i++) {
            for (const [name, row] of [['Ganztägig', allDay], ['Körper', body]] as const) {
              expect(Math.abs(row[i].x - head[i].x), `${view}/${mode} ${name} column ${i} x`).toBeLessThanOrEqual(0.5);
              expect(Math.abs(row[i].w - head[i].w), `${view}/${mode} ${name} column ${i} width`).toBeLessThanOrEqual(0.5);
            }
          }
        }
      }
      // week, hours: a tray chip released 4 px right of Sunday's line lands on Sunday. The pointer reaches that x over the date
      // bar (no target there) and goes straight down: the day is taken fresh at x, without the hysteresis of a day passed on
      // the way (before, the hit test's columns were 2 px per day too wide – x lay 9 px inside Saturday)
      await page.getByRole('button', { name: 'Woche', exact: true }).click();
      await page.waitForTimeout(700);
      const { rows } = await columnRows(page);
      const sunday = rows[0][rows[0].length - 1];
      const { id, press } = await trayChip(page, false);
      const ten = await boxOf(page.getByText('10:00', { exact: true }).first());
      const x = sunday.x + 4;
      const overBar = { x, y: sunday.y + sunday.h / 2 };
      await page.mouse.move(press.x, press.y);
      await page.mouse.down();
      const path: Point[] = [{ x: press.x + 12, y: press.y + 8 }, { x: press.x + 24, y: overBar.y }, overBar, { x, y: ten.y + ten.height / 2 + 4 }];
      let at = press;
      for (const to of path) {
        for (let i = 1; i <= 10; i++) {
          await page.mouse.move(at.x + ((to.x - at.x) * i) / 10, at.y + ((to.y - at.y) * i) / 10);
          await page.waitForTimeout(16);
        }
        at = to;
      }
      await page.mouse.up();
      await expect(page.getByRole('alert')).toContainText('Uhrzeit gesetzt');
      const block = await boxOf(page.locator(`${CUR} [data-itemid="${id}"]`).first());
      expect(block.x, 'the block stands in the Sunday column').toBeGreaterThanOrEqual(sunday.x - 0.5);
      expect(block.x + block.width).toBeLessThanOrEqual(sunday.x + sunday.w + 0.5);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    } finally {
      await own.close();
    }
    expect(errors, 'console or page errors').toEqual([]);
  });
});
