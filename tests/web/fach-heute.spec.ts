// Fach „Heute“ im Wochenboard (Paket r13-g21; Auftrag runde13-los-m, Paket G21 mit G21-E1 bis E3; Robin V390, V414, V415). Feste
// Uhr: Mittwoch, 4. November 2026 (KW 45). Szene aus tests/web/heute.ts: „Uni“, „Alltag“ (Art „Heute“), „Sport“; in KW 45 in
// „Alltag“ der Mittwoch, eine offene Aufgabe vom Montag mit Uhrzeit, Montag erledigt, ein Montags-Termin, Donnerstag und eine ohne
// Datum; je ein Kasterl in KW 44 und KW 46.
// - In Ruhe (G21-E1, E2): je Zeile gezählt der Rahmen „Heute“ und das Band „Allgemein“ 1-mal in KW 45 und 0-mal in jeder anderen
//   Zeile; der Rahmen heißt „Heute · Mi 4.“ und ist wie der heutige Tag markiert; Mittwoch und Montag offen stehen im Rahmen, der
//   Montag mit „seit Mo 09:00“ (nur der Beginn der Uhrzeit, Bedienhilfe „seit Montag 09:00–10:00“), Montag erledigt, Termin und
//   Donnerstag in „Allgemein“ mit ihrem Tag.
// - Ziehen (G21-E3, Maus): aus „Allgemein“ nach „Heute“ → Datum heute (die Details zeigen Mittwoch); zurück → Datum weg, Toast,
//   Rückgängig gibt es zurück; aus KW 46 nach „Heute“ → KW 45, Datum heute; über die Zellen anderer Wochen der Spalte ist nie ein
//   „Heute“ Ziel (0 Rahmen, der Rahmen in KW 45 nicht markiert), dort abgelegt ändert sich kein Datum.
// - Render-Probe: im Ziehen über „Heute“ und „Allgemein“ 0 Renders, der Drop rendert das Board (Gegenfall).
// - iPad (820, Finger): dieselbe Ruhe, Lesbarkeit des Rahmennamens und von „seit Mo …“, Zug aus „Allgemein“ nach „Heute“.

import type { CDPSession, Page } from '@playwright/test';

import { boxOf, expect, installRenderCounter, type Point, readRenderCount, startRenderCount, test } from './fixtures';
import {
  HEUTE_COLUMN,
  HEUTE_DATE,
  HEUTE_FRAME_LABEL,
  HEUTE_MONDAY,
  HEUTE_NEXT_WEEK,
  HEUTE_PREV_WEEK,
  HEUTE_SLOT,
  HEUTE_THURSDAY,
  HEUTE_WEEK,
  heuteItem,
  heuteScene,
  heuteSceneData,
  storedHeuteItem,
  UNI_COLUMN,
} from './heute';
import { expectLesbar } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const FRAME = `${SCENE} [data-slotframe="${HEUTE_WEEK}/${HEUTE_COLUMN}/${HEUTE_SLOT}"]`;
const toast = (page: Page) => page.getByRole('alert');

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const center = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

async function box(page: Page, selector: string): Promise<Box> {
  const b = await boxOf(page.locator(selector).first());
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

const card = (id: string) => `${SCENE} [data-itemid="${id}"][data-inline="1"]`;

/** Per rendered row of the board: frames and bands „Allgemein“ of the „Heute“ column, and frames marked as today. */
async function perRow(page: Page): Promise<Record<string, { frames: number; bands: number; today: number }>> {
  return page.evaluate(
    ({ scene, col }) => {
      const out: Record<string, { frames: number; bands: number; today: number }> = {};
      for (const row of document.querySelectorAll(`${scene} [data-boardweek]`)) {
        const week = row.getAttribute('data-boardweek') ?? '';
        out[week] = {
          frames: row.querySelectorAll(`[data-slotframe^="${week}/${col}/"]`).length,
          bands: row.querySelectorAll(`[data-freeband="${week}/${col}"]`).length,
          today: row.querySelectorAll(`[data-slotframe^="${week}/${col}/"][data-slottoday="1"]`).length,
        };
      }
      return out;
    },
    { scene: SCENE, col: HEUTE_COLUMN },
  );
}

/** Scrolls the board so that the row of `week` stands with its top at `top` px; the pointer rests aside. */
async function scrollRowTo(page: Page, week: string, top: number): Promise<void> {
  await page.evaluate(
    ({ sel, y }) => {
      const el = document.querySelector(sel)!;
      let n = el.parentElement;
      while (n && !(n.scrollHeight > n.clientHeight + 10 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement;
      n!.scrollTop += el.getBoundingClientRect().top - y;
    },
    { sel: `${SCENE} [data-boardweek="${week}"]`, y: top },
  );
  await page.mouse.move(5, 5);
  await page.waitForTimeout(500);
}

/** The frame „Heute“ shows the drag's target (its accent edge). */
async function frameIsTarget(page: Page): Promise<boolean> {
  return page.evaluate((sel) => {
    const f = document.querySelector(sel) as HTMLElement | null;
    if (!f) return false;
    const c = getComputedStyle(f).borderTopColor;
    return c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent';
  }, FRAME);
}

interface Hand {
  down(p: Point): Promise<void>;
  move(from: Point, to: Point, steps: number): Promise<Point>;
  up(): Promise<void>;
}

function mouseHand(page: Page): Hand {
  return {
    async down(p) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) {
        await page.mouse.move(p.x, p.y + i);
        await page.waitForTimeout(16);
      }
    },
    async move(from, to, steps) {
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
        await page.waitForTimeout(16);
      }
      return to;
    },
    async up() {
      await page.mouse.up();
    },
  };
}

function touchHand(page: Page, cdp: CDPSession): Hand {
  return {
    async down(p) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await page.waitForTimeout(450);
    },
    async move(from, to, steps) {
      for (let i = 1; i <= steps; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps, id: 1 }] });
        await page.waitForTimeout(16);
      }
      return to;
    },
    async up() {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
  };
}

/** The press point of a card: its left quarter (clear of the title's text and the checkbox). */
async function grip(page: Page, id: string): Promise<Point> {
  const b = await box(page, card(id));
  return { x: b.x + b.w * 0.25, y: b.y + b.h / 2 };
}

/** Drags card `id` with `hand` to the middle of the frame „Heute“ as it stands once the card is lifted, and lets go. */
async function dragIntoHeute(page: Page, hand: Hand, id: string): Promise<void> {
  const from = await grip(page, id);
  await hand.down(from);
  await page.waitForTimeout(300);
  const frame = await box(page, FRAME);
  // level first, then straight in (the frame stays where it is: it stands above the card's gap)
  let at = await hand.move(from, { x: frame.x + frame.w / 2, y: from.y }, 15);
  at = await hand.move(at, center(frame), 30);
  await page.waitForTimeout(300);
  const now = await box(page, FRAME);
  await hand.move(at, center(now), 5);
  await page.waitForTimeout(200);
  await hand.up();
  await page.waitForTimeout(700);
}

/** At rest (G21-E1, E2): the frame and the band in today's week only, the cards where the derivation puts them. */
async function expectRest(page: Page): Promise<void> {
  const rows = await perRow(page);
  const weeks = Object.keys(rows);
  expect(weeks, 'today’s week and its neighbours are rendered').toEqual(expect.arrayContaining([HEUTE_PREV_WEEK, HEUTE_WEEK, HEUTE_NEXT_WEEK]));
  for (const week of weeks) {
    const want = week === HEUTE_WEEK ? 1 : 0;
    expect(rows[week], `${week}: frame „Heute“, band „Allgemein“, today’s mark`).toEqual({ frames: want, bands: want, today: want });
  }
  await expect(page.locator(FRAME)).toHaveText(HEUTE_FRAME_LABEL);
  const frame = await box(page, FRAME);
  const inside = async (id: string) => {
    const b = await box(page, card(id));
    return b.y >= frame.y - 0.5 && b.y + b.h <= frame.y + frame.h + 0.5;
  };
  expect(await inside('h-mi'), 'Wednesday in „Heute“').toBe(true);
  expect(await inside('h-mo'), 'the open Monday task in „Heute“').toBe(true);
  for (const id of ['h-mo-done', 'h-mo-event', 'h-do', 'h-free']) {
    const b = await box(page, card(id));
    expect(b.y, `${id} in „Allgemein“ below the frame`).toBeGreaterThan(frame.y + frame.h - 0.5);
  }
  // „seit Mo“ in the same line with the start of its time (the whole time in the assistive text); Wednesday's own and „Allgemein“
  // keep their day
  await expect(page.locator(card('h-mo'))).toContainText('seit Mo 09:00');
  await expect(page.locator(card('h-mo'))).not.toContainText('10:00');
  await expect(page.locator(card('h-mo'))).toHaveAttribute('aria-label', /, seit Montag 09:00–10:00,/);
  await expect(page.locator(card('h-mo-event'))).toContainText('Mo 18:00–19:00');
  await expect(page.locator(card('h-mi'))).not.toContainText('seit');
  await expect(page.locator(card('h-mo-done'))).toContainText('Mo');
  await expect(page.locator(card('h-mo-done'))).not.toContainText('seit');
  await expect(page.locator(card('h-mo-event'))).not.toContainText('seit');
  // r14-gf9 (Robin N220): today's card says „heute“, Thursday – tomorrow – „morgen“ (before: „Mi“, „Do“)
  await expect(page.locator(card('h-mi'))).toContainText('heute');
  await expect(page.locator(card('h-do'))).toContainText('morgen');
}

test.describe('Fach „Heute“ im Wochenboard (Maus 1440)', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('in Ruhe: „Heute“ nur in der aktuellen Woche (je Zeile gezählt), „seit Mo“ für Offenes vom Montag, Erledigtes, Termin und Donnerstag in „Allgemein“', async ({ page }) => {
    await heuteScene(page);
    await scrollRowTo(page, HEUTE_WEEK, 220);
    await expectRest(page);
    // the seventh column of the scene's columns in other weeks: like a column without compartments – its cards from the top
    const prev = await box(page, card('h-prev'));
    const cell = await box(page, `${SCENE} [data-boardweek="${HEUTE_PREV_WEEK}"]`);
    expect(prev.y - cell.y, 'KW 44: the card at the cell’s top (no frame above it)').toBeLessThan(20);
  });

  // R13-GK3-B8, R13-GK3-G4 (SPEZ N187 §8.3 „Die senkrechte Heute-Marke bleibt lesbar (klebt im sichtbaren Bereich ihrer Zeile unter
  // dem Spaltenkopf …)“): scrolled up under the heads, the name of the frame „Heute“ moved out of sight with its row („He…“)
  test('die Heute-Marke klebt unter dem Spaltenkopf: ist die Zeile oben angeschnitten, steht der Name ganz sichtbar im Rahmen; zurückgescrollt wieder an seinem Platz', async ({ page }) => {
    await heuteScene(page);
    const name = page.locator(`${FRAME} [data-todayname]`);
    await scrollRowTo(page, HEUTE_WEEK, 220);
    const [restName, restFrame] = [await box(page, `${FRAME} [data-todayname]`), await box(page, FRAME)];
    const heads = await page.evaluate((scene) => Math.max(...[...document.querySelectorAll(`${scene} [aria-label^="Spalte "]`)].map((e) => e.getBoundingClientRect().bottom)), SCENE);
    // the row's top 16 px under the heads: before, the name's first letters lay there
    await scrollRowTo(page, HEUTE_WEEK, heads - 16);
    const [n, f] = [await box(page, `${FRAME} [data-todayname]`), await box(page, FRAME)];
    test.info().annotations.push({ type: 'Heute-Marke', description: JSON.stringify({ heads, rest: restName.y - restFrame.y, name: [n.y, n.y + n.h], frame: [f.y, f.y + f.h] }) });
    expect(f.y, 'the frame begins under the heads').toBeLessThan(heads - 4);
    expect(n.y, 'the name wholly below the heads').toBeGreaterThanOrEqual(heads - 0.5);
    expect(n.y + n.h, 'the name inside its frame').toBeLessThanOrEqual(f.y + f.h + 0.5);
    // nothing cut; the turn by −90° reads to the helper as one character per line (as in the iPad case below)
    const turned = 'gedrehter Name am Rand des Fachs (−90°, eine Zeile): die Messung liest jedes Zeichen als eigene Zeile';
    await expectLesbar(name, {
      name: 'Heute-Marke angeschnitten',
      ausnahme: [
        { pruefung: 'breite', grund: turned },
        { pruefung: 'zeichen', grund: turned },
        { pruefung: 'trennung', grund: turned },
      ],
    });
    // back: the name at its own place in the frame
    await scrollRowTo(page, HEUTE_WEEK, 220);
    const back = await box(page, `${FRAME} [data-todayname]`);
    expect(Math.abs(back.y - (await box(page, FRAME)).y - (restName.y - restFrame.y)), 'back at its place').toBeLessThanOrEqual(0.5);
  });

  test('Ziehen aus „Allgemein“ nach „Heute“ → Datum heute (Details zeigen Mittwoch); zurück → Datum weg, Toast, Rückgängig', async ({ page }) => {
    await heuteScene(page);
    await scrollRowTo(page, HEUTE_WEEK, 200);
    await dragIntoHeute(page, mouseHand(page), 'h-free');
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBe(HEUTE_DATE);
    expect((await storedHeuteItem(page, 'h-free'))?.slotId, 'no reference is stored for „Heute“').toBeUndefined();
    const frame = await box(page, FRAME);
    const landed = await box(page, card('h-free'));
    expect(landed.y + landed.h, 'the card stands in „Heute“').toBeLessThanOrEqual(frame.y + frame.h + 0.5);
    // the details show the day
    await page.locator(card('h-free')).click();
    const details = page.locator('[data-panel="details"]');
    await expect(details.getByRole('button', { name: 'Mittwoch, 4. November' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(details).toHaveCount(0);
    await page.waitForTimeout(600);
    // back: from „Heute“ down into „Allgemein“ (onto Thursday's card), released there – the date goes, with its toast
    const hand = mouseHand(page);
    const from = await grip(page, 'h-free');
    await hand.down(from);
    await page.waitForTimeout(300);
    const thursday = center(await box(page, card('h-do')));
    await hand.move(from, { x: from.x, y: thursday.y }, 40);
    await page.waitForTimeout(200);
    await hand.up();
    await expect(toast(page)).toContainText('Aus Fach „Heute“ genommen · Datum entfernt');
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBeUndefined();
    const out = await box(page, card('h-free'));
    const frameNow = await box(page, FRAME);
    expect(out.y, 'below the frame, in „Allgemein“').toBeGreaterThan(frameNow.y + frameNow.h - 0.5);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBe(HEUTE_DATE);
  });

  test('aus der nächsten Woche nach „Heute“ → KW 45, Datum heute; über Zellen anderer Wochen ist „Heute“ nie Ziel, dort ändert sich kein Datum', async ({ page }) => {
    await heuteScene(page);
    const hand = mouseHand(page);
    // first a card of KW 44 down into KW 46 of the same column, over the frame of KW 45: in KW 46 no frame is the target
    await scrollRowTo(page, HEUTE_PREV_WEEK, 140);
    const from = await grip(page, 'h-prev');
    await hand.down(from);
    await page.waitForTimeout(300);
    const nextCard = await box(page, card('h-next'));
    // onto the card of KW 46 (not below it: there the cell's „Löschen“ waits) – one look, then once more where it stands now (the
    // gap the card opened in KW 45 on its way moved KW 46 down)
    const into = { x: from.x, y: nextCard.y + nextCard.h / 2 };
    expect(into.y, 'KW 46 in view').toBeLessThan((page.viewportSize()?.height ?? 900) - 60);
    const at = await hand.move(from, into, 50);
    await page.waitForTimeout(300);
    await hand.move(at, center(await box(page, card('h-next'))), 10);
    await page.waitForTimeout(300);
    const rows = await perRow(page);
    expect(rows[HEUTE_NEXT_WEEK]?.frames ?? 0, 'KW 46: no frame').toBe(0);
    expect(await frameIsTarget(page), 'the frame of KW 45 is no target while the pointer is in KW 46').toBe(false);
    await hand.up();
    await expect.poll(async () => (await storedHeuteItem(page, 'h-prev'))?.week).toBe(HEUTE_NEXT_WEEK);
    expect((await storedHeuteItem(page, 'h-prev'))?.date, 'no date by the drop into another week').toBeUndefined();
    // then the card of KW 46 up into „Heute“: the week moves, then today's date
    await scrollRowTo(page, HEUTE_WEEK, 160);
    await dragIntoHeute(page, hand, 'h-next');
    await expect.poll(async () => storedHeuteItem(page, 'h-next')).toMatchObject({ week: HEUTE_WEEK, date: HEUTE_DATE });
  });

  test('Render-Probe: über „Heute“ und „Allgemein“ ziehen rendert nichts; der Drop rendert das Board (Gegenfall)', async ({ page }) => {
    const names = ['Board', 'WeekRowImpl', 'CardImpl', 'CellBackgroundImpl', 'AddFieldImpl', 'SlotFrameImpl', 'FreeBandImpl', 'DragLayer'];
    await installRenderCounter(page, names);
    await heuteScene(page);
    await scrollRowTo(page, HEUTE_WEEK, 220);
    const hand = mouseHand(page);
    const from = await grip(page, 'h-free');
    await hand.down(from);
    await page.waitForTimeout(500);
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    const frame = await box(page, FRAME);
    const thursday = center(await box(page, card('h-do')));
    let at = await hand.move(from, { x: from.x, y: frame.y + frame.h / 2 }, 30);
    await page.waitForTimeout(300);
    expect(await frameIsTarget(page), '„Heute“ is the target').toBe(true);
    at = await hand.move(at, { x: at.x, y: thursday.y }, 30);
    await hand.move(at, { x: at.x, y: frame.y + frame.h / 2 }, 30);
    await page.waitForTimeout(300);
    const counts = await readRenderCount(page);
    expect(counts, `renders while dragging ${JSON.stringify(counts)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    await hand.up();
    await expect.poll(async () => (await readRenderCount(page)).Board, 'the drop renders the board').toBeGreaterThan(0);
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBe(HEUTE_DATE);
  });
});

/**
 * R13-G21-B1: on a wide day („Heute · Mo 30.“, wider than „Mi 00.“) with ONE card in „Heute“ the frame is as tall as its name needs:
 * the name on its side stands wholly inside the frame (the frame's least height is measured with the name shown, in semibold).
 */
async function expectWideDayNameInside(page: Page): Promise<void> {
  const week = '2026-W49';
  const monday = '2026-11-30';
  const frameSel = `${SCENE} [data-slotframe="${week}/${HEUTE_COLUMN}/${HEUTE_SLOT}"]`;
  await heuteScene(
    page,
    {
      columns: heuteSceneData().columns,
      items: [heuteItem('w-mo', HEUTE_COLUMN, week, 'Arzt anrufen', { date: monday }), heuteItem('w-uni', UNI_COLUMN, week, 'Skript lesen')],
    },
    { now: new Date('2026-11-30T10:00:00+01:00').getTime(), week },
  );
  await scrollRowTo(page, week, 220);
  const frame = page.locator(frameSel);
  await expect(frame).toHaveText('Heute · Mo 30.');
  // the name's element (the turned text, its client rect is the box on its side)
  const r = await frame.evaluate((el) => {
    const f = el.getBoundingClientRect();
    const name = Array.from(el.querySelectorAll('*')).find((e) => e.children.length === 0 && e.textContent === 'Heute · Mo 30.');
    if (!name) return null;
    const b = name.getBoundingClientRect();
    return { frameTop: f.top, frameBottom: f.bottom, nameTop: b.top, nameBottom: b.bottom };
  });
  expect(r, 'the name’s element').not.toBeNull();
  if (!r) return;
  expect(r.nameTop, `name below the frame's top ${JSON.stringify(r)}`).toBeGreaterThanOrEqual(r.frameTop - 0.5);
  expect(r.nameBottom, `name above the frame's bottom ${JSON.stringify(r)}`).toBeLessThanOrEqual(r.frameBottom + 0.5);
  // the one card stands in the frame
  const c = await box(page, card('w-mo'));
  const f = await box(page, frameSel);
  expect(c.y >= f.y - 0.5 && c.y + c.h <= f.y + f.h + 0.5, 'the Monday card in „Heute“').toBe(true);
}

test.describe('Fach „Heute“: breiter Tag, ein Kasterl (R13-G21-B1)', { tag: ['@board', '@faecher'] }, () => {
  test('Maus 1440: „Heute · Mo 30.“ steht mit einem Kasterl ganz im Rahmen', { tag: '@desktop' }, async ({ page }) => {
    await expectWideDayNameInside(page);
  });
  test('iPad 820: „Heute · Mo 30.“ steht mit einem Kasterl ganz im Rahmen', { tag: '@ipad' }, async ({ page }) => {
    await expectWideDayNameInside(page);
  });
});

test.describe('Fach „Heute“ im Wochenboard (iPad 820, Finger)', { tag: ['@ipad', '@board', '@faecher'] }, () => {
  test('in Ruhe wie mit der Maus, Rahmenname und „seit Mo …“ ganz lesbar; mit dem Finger aus „Allgemein“ nach „Heute“ → Datum heute', async ({ page }) => {
    await heuteScene(page);
    await scrollRowTo(page, HEUTE_WEEK, 220);
    await expectRest(page);
    // the frame's name on its side (the frame holds cards): nothing cut. Its turn by −90° reads to the helper as one character per
    // line (it measures the client rects), so width, characters per line and split words are lifted for this case only
    const turned = 'gedrehter Name am Rand des Fachs (−90°, eine Zeile): die Messung liest jedes Zeichen als eigene Zeile';
    await expectLesbar(page.locator(FRAME).getByText(HEUTE_FRAME_LABEL), {
      ausnahme: [
        { pruefung: 'breite', grund: turned },
        { pruefung: 'zeichen', grund: turned },
        { pruefung: 'trennung', grund: turned },
      ],
    });
    // „seit Mo 09:00“ whole in its one line (with the end time it was cut here: „seit Mo 09:00–1…“, 123 px)
    await expectLesbar(page.locator(card('h-mo')).getByText('seit Mo 09:00'));
    const cdp = await page.context().newCDPSession(page);
    await dragIntoHeute(page, touchHand(page, cdp), 'h-free');
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBe(HEUTE_DATE);
    // the other cards did not change their dates
    expect((await storedHeuteItem(page, 'h-mo'))?.date).toBe(HEUTE_MONDAY);
    expect((await storedHeuteItem(page, 'h-do'))?.date).toBe(HEUTE_THURSDAY);
  });
});
