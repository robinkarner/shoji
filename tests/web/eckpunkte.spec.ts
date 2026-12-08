// Corner dots on larger devices (Paket r14-gp, Auftrag runde14-1.0.2-teil-c Paket GP, E35; Robin N265: „diese 2 Reihen vertikalen
// Punkte, ganz oben dezent im Eck, ganz klein … kaum Breite nehmend … für alle größeren Devices, beziehungsweise Handy vielleicht
// ausgenommen“). The form before r14-ks (2 × 2 dots of 2 px), no grip: they lie in the element's padding and take no press.
// - Mouse (desktop 1440): the dots of a board card, a calendar block and a tray chip show only while the pointer is over it.
// - Touch from 768 px (ipad 820 × 1180 and 1180 × 820): quiet at rest (0.35) on board cards, on blocks that have room for them and
//   on tray chips; never a target (a press at their place reaches what lies beneath).
// - The phone's operation (mobile 390): none in the board and the calendar.
// - No width: the text boxes of every element in view at 1440, 1180t and 820t equal those before the change (eckpunkte-vorher.json,
//   taken at the test build of 7333124 before the first code change; ±0.5 px), and no box of the dots meets a text box, a sign or
//   the checkbox (at least 1.5 px apart; the core keeps 2, tests/unit/cardCheckbox.test.ts).
// The baseline is written only on purpose – before a deliberate change of the elements' layout (L-78), against the build before
// it: ECKPUNKTE_VORHER=schreiben with PW_WORKERS=1 (the projects one after the other) puts each project's boxes into the JSON beside
// this spec instead of comparing (r14-gp: the copied test build of 7333124 served on 8121, APP_TEST_PORT/APP_TESTFASSUNG).
// r14-gk (Auftrag runde14-1.0.2-teil-d Paket GK, E41; Robin N293: „Kalender würde ich sie eher ganz weglassen, tatsächlich sogar …
// Das sind halt einfach Einträge. Im Wochenboard hat man etwas mehr Platz“; L-78): the calendar carries no dots any more – no block,
// all-day item, section item, tray chip or drag ghost, at rest, while hovered and at the touch; its text boxes stay those before
// r14-gp (the same baseline). The board keeps its dots exactly as after r14-gp (its cases here unchanged; its ghost the counter case).
// Nacharbeit Los 1.1-K (r14-kw, KE12; L-78): the all-day row's items begin and end on the lines of the items below them – in
// „Zeitbereiche“ 4 px narrower (two side by side 2 px each), and a title that then needs one line more grows by it. Only these 18
// entries of the baseline (all in [data-alldayrow], no text boxes) carry width and height measured at 5cbd409; all else as before.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { Locator, Page } from '@playwright/test';

import { expect, gotoReady, holdPointOf, mouseDrag, onScreen, test, touchDrag } from './fixtures';
import vorher from './eckpunkte-vorher.json';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
/** Board cards (the web wrapper with data-itemid) and the calendar's blocks and tray chips (data-calhover). */
const BOARD_ITEMS = `${SCENE} [data-itemid]`;
const CALENDAR_ITEMS = `${SCENE} [data-calhover]`;

/** A text box relative to its element: left, top, width, height (px, two decimals). */
type TextBox = [number, number, number, number];
interface ElementBoxes {
  w: number;
  h: number;
  texts: TextBox[];
  /** r14-zz: which of `texts` belong to a clock time or an estimate of the second line (absent in the baseline). */
  line?: boolean[];
}

/**
 * r14-zz (KE14, KE15; Robin N300, L-78): the clock time of the second line is drawn anew – a card draws only the parts that fit (its
 * hidden weekday is gone), a block's time is as wide as its text. Its boxes keep their place (left and top as in the baseline; what
 * stands there at which width: zweite-zeile.spec.ts); every other box – each title – equals the baseline on all four sides.
 */
function expectBoxes(now: ElementBoxes, before: ElementBoxes, what: string): void {
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;
  now.texts.forEach((t, i) => {
    const line = now.line?.[i] ?? false;
    const found = before.texts.some((b) => near(t[0], b[0]) && near(t[1], b[1]) && (line || (near(t[2], b[2]) && near(t[3], b[3]))));
    expect(found, `${what}: text ${i} [${t.join(', ')}] ${line ? 'starts' : 'stands'} where it stood (${JSON.stringify(before.texts)})`).toBe(true);
  });
  const rest = now.line?.filter((l) => l).length ?? 0;
  if (rest === 0) expect(now.texts.length, `${what}: text boxes`).toBe(before.texts.length);
}
type ViewBoxes = Record<string, ElementBoxes>;

/** The elements of `sel` wholly in view, keyed by item id and occurrence, with every text box (RN-Web Text: dir="auto"). */
function boxesIn(page: Page, sel: string): Promise<ViewBoxes> {
  return page.evaluate((s) => {
    const out: Record<string, { w: number; h: number; texts: [number, number, number, number][]; line: boolean[] }> = {};
    const seen = new Map<string, number>();
    const round = (v: number) => Math.round(v * 100) / 100;
    for (const el of document.querySelectorAll<HTMLElement>(s)) {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) continue;
      if (Number(getComputedStyle(el).opacity) < 0.01) continue;
      const id = el.getAttribute('data-itemid') ?? '';
      const n = seen.get(id) ?? 0;
      seen.set(id, n + 1);
      const drawn = [...el.querySelectorAll<HTMLElement>('[dir="auto"]')].map((t) => ({ t, b: t.getBoundingClientRect() })).filter((x) => x.b.width > 0 && x.b.height > 0);
      const texts = drawn.map(({ b }) => [round(b.left - r.left), round(b.top - r.top), round(b.width), round(b.height)] as [number, number, number, number]);
      const line = drawn.map(({ t }) => t.closest('[data-metatime], [data-blocktime], [data-duration]') !== null);
      out[`${id}#${n}`] = { w: round(r.width), h: round(r.height), texts, line };
    }
    return out;
  }, sel);
}

/** The boxes once two samples 300 ms apart agree (the calendar publishes its geometry after its transition). */
async function settledBoxes(page: Page, sel: string): Promise<ViewBoxes> {
  let last = '';
  let boxes: ViewBoxes = {};
  await expect
    .poll(
      async () => {
        boxes = await boxesIn(page, sel);
        const key = JSON.stringify(boxes);
        const same = key === last;
        last = key;
        return same;
      },
      { timeout: 10_000, intervals: [300] },
    )
    .toBe(true);
  return boxes;
}

/** The views and window sizes a project measures: the desktop at 1440 × 900, the iPad upright (820t) and across (1180t). */
const SIZES: Record<string, { key: string; width: number; height: number }[]> = {
  desktop: [{ key: '1440', width: 1440, height: 900 }],
  ipad: [
    { key: '820t', width: 820, height: 1180 },
    { key: '1180t', width: 1180, height: 820 },
  ],
};
const VIEWS = [
  { key: 'board', path: '/', sel: BOARD_ITEMS },
  { key: 'calendar', path: '/calendar', sel: CALENDAR_ITEMS },
] as const;

type Baseline = Record<string, Record<string, ViewBoxes>>;

/** A box in window coordinates. */
interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Air between two boxes along the axis where they lie apart (negative: they overlap on both axes). */
const air = (a: Rect, b: Rect) => Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);

/**
 * Every element in view with dots: their box, opacity and pointer events, its text boxes and the drawn checkbox (the square face
 * of 20 or 14 px inside `data-checkfor`, or the appointment's sign `data-eventmark`; both are siblings of the element).
 */
function dotsIn(page: Page, sel: string) {
  return page.evaluate((s) => {
    const rect = (b: DOMRect) => ({ left: b.left, top: b.top, right: b.right, bottom: b.bottom });
    return [...document.querySelectorAll<HTMLElement>(s)].flatMap((el) => {
      const dots = el.querySelector<HTMLElement>('[data-gripdots]');
      const r = el.getBoundingClientRect();
      if (!dots || r.width <= 0 || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return [];
      const id = el.getAttribute('data-itemid') ?? '';
      // every text and every sign (Lucide svg: paperclip, `Repeat`, note, flame) – a sign may run on past the text's box
      const texts = [...el.querySelectorAll<Element>('[dir="auto"], svg')].filter((t) => !t.closest('[data-gripdots]')).map((t) => t.getBoundingClientRect()).filter((b) => b.width > 0).map(rect);
      const host = document.querySelector(`${s.split(' ')[0]} [data-checkfor="${id}"]`);
      const face = host ? [...host.querySelectorAll<HTMLElement>('div')].find((d) => {
        const b = d.getBoundingClientRect();
        return Math.abs(b.width - b.height) < 0.5 && (Math.round(b.width) === 20 || Math.round(b.width) === 14);
      }) : document.querySelector<HTMLElement>(`${s.split(' ')[0]} [data-eventmark="${id}"]`);
      const d = dots.getBoundingClientRect();
      return [{ id, corner: dots.getAttribute('data-gripdots'), dots: rect(d), opacity: Number(getComputedStyle(dots).opacity), events: getComputedStyle(dots).pointerEvents, texts, check: face ? rect(face.getBoundingClientRect()) : null, el: rect(r) }];
    });
  }, sel);
}

/** The corner dots anywhere in the shown view (the calendar's grid, its all-day row, its sections and its tray). */
const dotsInScene = (page: Page) => page.locator(`${SCENE} [data-gripdots]`).count();

/**
 * Lifts `el` as the project's pointer does (the mouse from 4 px on, the finger after its hold) and counts the corner dots in the
 * ghost while it is up; the element lands 30 px further (each test has its own data).
 */
async function ghostDots(page: Page, el: Locator, touch: boolean): Promise<{ shown: boolean; dots: number }> {
  const from = await holdPointOf(el);
  const to = { x: from.x + 30, y: from.y + 30 };
  let seen = { shown: false, dots: -1 };
  const during = async () => {
    seen = await page.evaluate(() => {
      const ghosts = [...document.querySelectorAll<HTMLElement>('[data-dragghost]')].filter((g) => Number(getComputedStyle(g).opacity) > 0.01 && g.getBoundingClientRect().width > 0);
      return { shown: ghosts.length > 0, dots: ghosts.reduce((n, g) => n + g.querySelectorAll('[data-gripdots]').length, 0) };
    });
  };
  if (touch) await touchDrag(page, from, to, { hold: true, during });
  else await mouseDrag(page, from, to, { during });
  return seen;
}

/** A block of the shown page (the pager keeps its neighbours mounted aside) and a chip of the tray beside the grid, wholly in view. */
async function blockAndChip(page: Page): Promise<{ block: Locator; chip: Locator }> {
  const items = await page.locator(CALENDAR_ITEMS).evaluateAll((els) =>
    els
      .filter((e) => {
        const r = e.getBoundingClientRect();
        const pg = e.closest('[data-calpage]');
        return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && (!pg || pg.getAttribute('data-calpage') === 'current');
      })
      .map((e) => ({ id: e.getAttribute('data-itemid') ?? '', chip: !e.closest('[data-calpage]') })),
  );
  const block = items.find((i) => !i.chip);
  const chip = items.find((i) => i.chip);
  expect(block, 'a block in the grid').toBeDefined();
  expect(chip, 'a chip of the tray beside the grid').toBeDefined();
  const at = (id: string) => page.locator(`${CALENDAR_ITEMS}[data-itemid="${id}"]`).first();
  return { block: at(block!.id), chip: at(chip!.id) };
}

test.describe('Eckpunkte: kein Titel verliert Breite (E35)', { tag: ['@desktop', '@ipad', '@board', '@kalender'] }, () => {
  // r14-gk (E41, N293; L-78: before „the calendar shows them where they fit, at least one element“): the calendar none, its text
  // boxes as before r14-gp; the board as after r14-gp
  test('Text-Rechtecke in Wochenboard und Kalender bei 1440, 1180t und 820t wie vor den Punkten; im Wochenboard Punkte neben Text und Haken, im Kalender keine', async ({ page }) => {
    test.setTimeout(180_000);
    const project = test.info().project.name;
    const capture = process.env.ECKPUNKTE_VORHER;
    const measured: Record<string, ViewBoxes> = {};
    for (const size of SIZES[project] ?? []) {
      await page.setViewportSize({ width: size.width, height: size.height });
      for (const view of VIEWS) {
        await gotoReady(page, view.path);
        await expect(page.locator(view.sel).first()).toBeVisible();
        const key = `${view.key}-${size.key}`;
        measured[key] = await settledBoxes(page, view.sel);
        if (capture) continue;
        const before = (vorher as unknown as Baseline)[project]?.[key];
        expect(before, `${key}: baseline`).toBeDefined();
        // r14-kr2 (E57, L-78 with N310): the tray's groups are 24 px higher, so its last chips may stand below the view – they are
        // measured where the list shows them, against the same baseline (nothing of it is left out)
        for (const id of Object.keys(before).filter((k) => view.key === 'calendar' && !(k in measured[key]))) {
          const chip = `${SCENE} [data-traychip][data-itemid="${id.replace(/#\d+$/, '')}"]`;
          if ((await page.locator(chip).count()) === 0) continue;
          await page.locator(chip).first().evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
          Object.assign(measured[key], await settledBoxes(page, chip));
        }
        expect(Object.keys(measured[key]).sort(), `${key}: the same elements in view`).toEqual(Object.keys(before).sort());
        for (const [id, b] of Object.entries(before)) {
          const a = measured[key][id];
          expect(Math.abs(a.w - b.w), `${key} ${id}: width`).toBeLessThanOrEqual(0.5);
          expect(Math.abs(a.h - b.h), `${key} ${id}: height`).toBeLessThanOrEqual(0.5);
          expectBoxes(a, b, `${key} ${id}`);
        }
        // the dots keep clear of every text box and of the checkbox
        const seen = await dotsIn(page, view.sel);
        for (const d of seen) {
          for (const t of d.texts) expect(air(d.dots, t), `${key} ${d.id}: dots beside the text`).toBeGreaterThanOrEqual(1.5);
          if (d.check) expect(air(d.dots, d.check), `${key} ${d.id}: dots beside the checkbox`).toBeGreaterThanOrEqual(1.5);
          // inside the element, in its padding
          expect(d.dots.left >= d.el.left && d.dots.right <= d.el.right && d.dots.top >= d.el.top && d.dots.bottom <= d.el.bottom, `${key} ${d.id}: inside`).toBe(true);
        }
        // every board card has its dots; the calendar none (E41) – no element in view and nothing anywhere in the view
        if (view.key === 'board') expect(seen.length, `${key}: dots on every card`).toBe(Object.keys(measured[key]).length);
        else {
          expect(seen.length, `${key}: no dots on blocks and chips`).toBe(0);
          expect(await dotsInScene(page), `${key}: no dots in the calendar`).toBe(0);
        }
      }
    }
    if (capture === 'schreiben') {
      const file = join(dirname(test.info().file), 'eckpunkte-vorher.json');
      const stand = (await (await page.request.get('/stempel.json')).json()) as { commit: string; ordner: string };
      const all = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      all._zweck = `Text-Rechtecke vor r14-gp (Testfassung ${stand.ordner}, Commit ${stand.commit.slice(0, 7)}): je Projekt, Ansicht und Breite die Elemente im Bild mit Breite, Höhe und ihren Text-Kästen relativ zum Element [links, oben, Breite, Höhe]. Nur lesen; neu nur vor einer gewollten Änderung (Kopf von eckpunkte.spec.ts).`;
      all[project] = measured;
      writeFileSync(file, `${JSON.stringify(all, null, 1)}\n`);
    }
  });
});

test.describe('Eckpunkte: Maus (E35)', { tag: ['@desktop', '@board', '@kalender'] }, () => {
  test('Wochenboard: die Punkte erscheinen nur beim Darüberfahren, oben rechts außen 7–13 px, ohne Druckziel', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.locator(BOARD_ITEMS).first()).toBeVisible();
    const card = await onScreen(page.locator(BOARD_ITEMS));
    const dots = card.locator('[data-gripdots]');
    await expect(dots).toHaveCount(1);
    await page.mouse.move(2, 450);
    await expect.poll(() => dots.evaluate((d) => Number(getComputedStyle(d).opacity))).toBe(0);
    await card.hover();
    await expect.poll(() => dots.evaluate((d) => Number(getComputedStyle(d).opacity))).toBe(1);
    const c = (await card.boundingBox())!;
    const b = (await dots.boundingBox())!;
    expect(Math.round(c.x + c.width - (b.x + b.width)), 'outer 7 px from the right').toBe(7);
    expect(Math.round(b.y - c.y), 'outer 7 px from the top').toBe(7);
    expect([Math.round(b.width), Math.round(b.height)]).toEqual([6, 6]);
    // no target: the press at their place goes to the card beneath
    expect(await dots.evaluate((d) => getComputedStyle(d).pointerEvents)).toBe('none');
    const under = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('[data-gripdots]') !== null, [b.x + 3, b.y + 3]);
    expect(under, 'the point of the dots hits the card, not the dots').toBe(false);
    await page.mouse.move(2, 450);
    await expect.poll(() => dots.evaluate((d) => Number(getComputedStyle(d).opacity))).toBe(0);
  });

  // r14-gk (E41, N293; L-78: before „Block und Ablage-Chip zeigen die Punkte beim Darüberfahren“): hovering shows the frame alone
  test('Kalender: Block und Ablage-Chip zeigen beim Darüberfahren nur ihren Rahmen, keine Punkte (E41)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator(CALENDAR_ITEMS).first()).toBeVisible();
    // a block in the grid and a chip of the tray beside it (1440: the tray stands beside the grid)
    const { block, chip } = await blockAndChip(page);
    for (const el of [block, chip]) {
      await page.mouse.move(2, 450);
      await expect(el).toHaveAttribute('data-calhover', 'false');
      await el.hover();
      // the hover is real (its frame shows) – and no dots, in the element or anywhere in the calendar
      await expect(el).toHaveAttribute('data-calhover', 'true');
      await expect(el.locator('[data-gripdots]')).toHaveCount(0);
      expect(await dotsInScene(page), 'no dots in the calendar while hovered').toBe(0);
    }
    await page.mouse.move(2, 450);
  });

  // r14-gk (E41; L-78: r14-gp drew the dots in the calendar's ghost as hovered): the ghost of a lifted block and of a tray chip
  // carries none; the board's card ghost keeps them (E35, the counter case: the same count finds them there)
  test('Geist beim Ziehen: im Kalender ohne Punkte (Block und Ablage-Chip), im Wochenboard mit (E41)', async ({ page }) => {
    await gotoReady(page, '/calendar');
    await expect(page.locator(CALENDAR_ITEMS).first()).toBeVisible();
    const { block } = await blockAndChip(page);
    const fromBlock = await ghostDots(page, block, false);
    expect(fromBlock, 'a block lifted: the ghost shows without dots').toEqual({ shown: true, dots: 0 });
    await gotoReady(page, '/calendar');
    const { chip } = await blockAndChip(page);
    const fromChip = await ghostDots(page, chip, false);
    expect(fromChip, 'a tray chip lifted: the ghost shows without dots').toEqual({ shown: true, dots: 0 });
    await gotoReady(page, '/');
    await expect(page.locator(BOARD_ITEMS).first()).toBeVisible();
    const fromCard = await ghostDots(page, await onScreen(page.locator(BOARD_ITEMS)), false);
    expect(fromCard, 'a board card lifted: its ghost carries the dots').toEqual({ shown: true, dots: 1 });
  });
});

test.describe('Eckpunkte: Touch ab 768 px (E35)', { tag: ['@ipad', '@board', '@kalender'] }, () => {
  test('iPad hoch: jedes Kasterl trägt die Punkte in Ruhe mit 0,35; Titel ganz lesbar, Haken 44 px', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = page.locator(BOARD_ITEMS);
    await expect(cards.first()).toBeVisible();
    const seen = await dotsIn(page, BOARD_ITEMS);
    expect(seen.length, 'cards with dots in view').toBeGreaterThan(3);
    for (const d of seen) {
      expect(d.opacity, d.id).toBeCloseTo(0.35, 2);
      expect(d.events, d.id).toBe('none');
      expect(d.corner, d.id).toBe('top');
    }
    // unchanged where nothing should change: the title readable, the checkbox a 44-px target
    const card = await onScreen(cards);
    await expectLesbar(card.locator('[data-cardtitle]').first());
    const id = await card.getAttribute('data-itemid');
    const check = page.locator(`${SCENE} [data-checkfor="${id}"]`);
    if ((await check.count()) > 0) await expectTouchZiel(check.first(), 44);
  });

  // r14-gk (E41, Robin N293; L-78: r14-gp put the dots here at rest with 0.35, all on one line outer 1 px from the right, R14-GP-G2):
  // at the touch from 768 px no block, all-day item, section item or tray chip carries dots – across with the tray beside the grid,
  // upright; nor does the ghost of a lifted block or chip, while the board's card ghost keeps them (the counter case)
  test('iPad quer und hoch: kein Element des Kalenders trägt Punkte, auch der Geist beim Heben nicht; der Geist eines Kasterl schon (E41)', async ({ page }) => {
    for (const size of [
      { width: 820, height: 1180 },
      { width: 1180, height: 820 },
    ]) {
      await page.setViewportSize(size);
      await gotoReady(page, '/calendar');
      await expect(page.locator(CALENDAR_ITEMS).first()).toBeVisible();
      expect(await page.locator(CALENDAR_ITEMS).count(), `${size.width}: elements drawn`).toBeGreaterThan(3);
      expect(await dotsInScene(page), `${size.width}: no dots in the calendar`).toBe(0);
    }
    // across: a block of the grid and a chip of the tray beside it, each held until its ghost shows
    const { block } = await blockAndChip(page);
    expect(await ghostDots(page, block, true), 'a block held: the ghost shows without dots').toEqual({ shown: true, dots: 0 });
    await gotoReady(page, '/calendar');
    const { chip } = await blockAndChip(page);
    // unchanged where nothing should change: the chip's circle a 44-px target
    const check = page.locator(`${SCENE} [data-checkfor="${await chip.getAttribute('data-itemid')}"]`);
    if ((await check.count()) > 0) await expectTouchZiel(check.first(), 44);
    expect(await ghostDots(page, chip, true), 'a tray chip held: the ghost shows without dots').toEqual({ shown: true, dots: 0 });
    await gotoReady(page, '/');
    await expect(page.locator(BOARD_ITEMS).first()).toBeVisible();
    expect(await ghostDots(page, await onScreen(page.locator(BOARD_ITEMS)), true), 'a board card held: its ghost carries the dots').toEqual({ shown: true, dots: 1 });
  });
});

// r14-gk (E41): the calendar has none in any width – here the phone, where neither view had any since r14-gp
test.describe('Eckpunkte: Handy (E35)', { tag: ['@mobile', '@handy', '@kalender'] }, () => {
  test('390 px: keine Punkte im Board und im Kalender', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.locator(`${SCENE} [role="button"][aria-label]`).first()).toBeVisible();
    await expect(page.locator(`${SCENE} [data-gripdots]`)).toHaveCount(0);
    await gotoReady(page, '/calendar');
    await expect(page.locator(CALENDAR_ITEMS).first()).toBeVisible();
    await expect(page.locator(`${SCENE} [data-gripdots]`)).toHaveCount(0);
  });
});
