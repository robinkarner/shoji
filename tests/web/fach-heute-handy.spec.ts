// „Heute“ am Handy, in den Details und an der Tastatur; Wahl freischalten (Paket r13-g22; Auftrag runde13-los-m, Paket G22 mit
// G22-E1 bis E4; Robin V390 „sonder fächer typ: heute“, V414 „Nur in der aktuellen Woche sichtbar“). Feste Uhr: Mittwoch,
// 4. November 2026 (KW 45). Szene aus tests/web/heute.ts: „Uni“, „Alltag“ (Art „Heute“), „Sport“; in KW 45 in „Alltag“ der
// Mittwoch, eine offene Aufgabe vom Montag mit Uhrzeit, Montag erledigt, ein Montags-Termin, Donnerstag und eine ohne Datum.
// Handy (390, Finger):
// - in Ruhe: „Heute · Mi 4.“ auf genau einer Seite (der aktuellen Woche), auf 0 anderen gezählt; „seit Mo 09:00“; Folgewoche ohne
//   Abschnitte; Rahmenname und „seit Mo …“ ganz lesbar;
// - Zug aus „Allgemein“ nach „Heute“ setzt das Datum heute, zurück nimmt es (Toast, Rückgängig);
// - Zug über die rechte Kante in die nächste Woche: landet in deren „Alltag“ ohne Abschnitte;
// - Render-Probe: über „Heute“ und „Allgemein“ ziehen rendert nichts, das Ablegen rendert die Seite (Gegenfall);
// - Details eines Kasterls in „Heute“ ohne Fach-Chips (Gegenfall: eine Spalte mit eigenen Fächern zeigt sie);
// - Spalten-Manager: die Karte „Heute“ ganz lesbar, 44 px; die Wahl legt das Fach an.
// Maus (1440):
// - Details und Detailkarte (Kalender) in einer Heute-Spalte: 0 Fach-Chips, der Chip „Spalte · Fach“ nennt nur die Spalte, sein
//   Menü ohne „Fach“ (Gegenfall: eigene Fächer). Since r14-kg2 (Nacharbeit Los 1.1-M, L-78) the chip is named „Spalte: <Name>“ (its
//   row „Spalte“ in the card's form), the menu still „Spalte und Fach“; with compartments of its own it names the column only;
// - Tastatur: Heben mit der Leertaste, mit den Pfeilen nach „Heute“ (Datum heute); aus KW 46 nach oben nach „Allgemein“;
// - Wahl „Heute“ im Board-Fenster (Frage beim Wechsel von „Eigene“, Rückgängig) und im Spalten-Manager (sofort angelegt);
// - Kalender: am heutigen Tag angelegt steht im Board in „Heute“; ein Zug aus „Heute“ auf morgen gibt das Datum von morgen, im Board
//   steht es dann in „Allgemein“.
// iPad (820): die Karte „Heute“ im Board-Fenster ganz lesbar, 44 px.

import type { CDPSession, Locator, Page } from '@playwright/test';

import { fertigKnopf, spaltenBearbeitenUmschalten } from './ansicht';
import { boxOf, expect, gotoReady, holdUntilLifted, installRenderCounter, mouseDrag, type Point, readRenderCount, startRenderCount, test } from './fixtures';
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
  heuteScene,
  heuteSceneData,
  SPORT_COLUMN,
  storedHeuteItem,
  UNI_COLUMN,
} from './heute';
import { anlegenAmOrt } from './kalenderFlaeche';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const PAGE = (week: string) => `${SCENE} [data-mpage="${week}"]`;
const PHONE_FRAME = `${PAGE(HEUTE_WEEK)} [data-mslotframe="${HEUTE_WEEK}/${HEUTE_COLUMN}/${HEUTE_SLOT}"]`;
const toast = (page: Page) => page.getByRole('alert').filter({ has: page.getByRole('button', { name: 'Rückgängig' }) });
/** The sentence under the cards when „Heute“ is chosen (SlotEditor TODAY_KIND_MORE). */
const TODAY_MORE = 'Was du hineinlegst, bekommt das heutige Datum; Unerledigtes bleibt mit „seit Mo“.';
const TURNED = 'gedrehter Name am Rand des Fachs (−90°, eine Zeile): die Messung liest jedes Zeichen als eigene Zeile';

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

/**
 * The scene with „Uni“ (Vorlesung · Übung; „Skript lesen“ in „Vorlesung“, dated today – it stands on the calendar's page) and
 * „Sport“ (Ausdauer) of the kind „Eigene“ – the counter cases.
 */
function ownSlotsData(alltagFirst = false) {
  const data = heuteSceneData();
  data.columns = data.columns.map((c) => {
    if (c.id === UNI_COLUMN) return { ...c, slots: [{ id: 's-vl', label: 'Vorlesung' }, { id: 's-ue', label: 'Übung' }], ...(alltagFirst ? { order: 1 } : {}) };
    if (c.id === SPORT_COLUMN) return { ...c, slots: [{ id: 's-aus', label: 'Ausdauer' }] };
    if (c.id === HEUTE_COLUMN && alltagFirst) return { ...c, order: 0 };
    return c;
  });
  data.items = data.items.map((i) => (i.id === 'u-1' ? { ...i, slotId: 's-vl', date: HEUTE_DATE } : i));
  return data;
}

// --- phone ---------------------------------------------------------------------------------------------------------------------

/** A card on the phone page of `week` by its title (its button's label begins with it). */
const phoneCard = (page: Page, week: string, title: string) => page.locator(`${PAGE(week)} [role="button"][aria-label^="${title}"]`).first();

/** Per mounted page: the frames of „Alltag“ and those marked as today's day. */
async function framesPerPage(page: Page): Promise<Record<string, { frames: number; today: number }>> {
  return page.evaluate(
    ({ scene, col }) => {
      const out: Record<string, { frames: number; today: number }> = {};
      for (const p of document.querySelectorAll(`${scene} [data-mpage]`)) {
        const week = p.getAttribute('data-mpage') ?? '';
        out[week] = {
          frames: p.querySelectorAll(`[data-mslotframe^="${week}/${col}/"]`).length,
          today: p.querySelectorAll(`[data-mslotframe^="${week}/${col}/"][data-slottoday="1"]`).length,
        };
      }
      return out;
    },
    { scene: SCENE, col: HEUTE_COLUMN },
  );
}

/**
 * Where a finger holds a card on the page of today's week: its body, 40 px in from the left (r14-ks, E22, L-78: no grip any more –
 * before its 44-px grip at the right).
 */
async function gripOf(page: Page, title: string, week = HEUTE_WEEK): Promise<Point> {
  const c = await boxOf(phoneCard(page, week, title));
  return { x: c.x + 40, y: c.y + c.height / 2 };
}

const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Point) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] });

/** The hand of r12-p13 gripDrag: hold the card until it lifts, to the target, one look, re-grab where it stands now, release. */
async function gripDrag(page: Page, cdp: CDPSession, from: Point, target: () => Promise<Point>, during?: () => Promise<void>): Promise<void> {
  const move = async (a: Point, b: Point, steps: number) => {
    for (let i = 1; i <= steps; i++) {
      await touch(cdp, 'touchMove', { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps });
      await page.waitForTimeout(16);
    }
  };
  await touch(cdp, 'touchStart', from);
  // r14-ks: the hold on the body lifts (until the ghost shows, L-42)
  expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
  const first = await target();
  await move(from, first, 30);
  await page.waitForTimeout(400);
  const again = await target();
  await move(first, again, 10);
  await page.waitForTimeout(300);
  if (during) await during();
  await touch(cdp, 'touchEnd');
  await page.waitForTimeout(700);
}

/** Does the card stand inside the phone's frame „Heute“? */
async function inPhoneFrame(page: Page, title: string): Promise<boolean> {
  const f = await box(page, PHONE_FRAME);
  const c = await boxOf(phoneCard(page, HEUTE_WEEK, title));
  return c.y >= f.y - 0.5 && c.y + c.height <= f.y + f.h + 0.5;
}

/** The week the phone's head shows („KW 45“). */
const headWeek = (page: Page) => page.evaluate(() => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] ?? '');

test.describe('Fach „Heute“ am Handy (390, Finger)', { tag: ['@mobile', '@faecher', '@handy'] }, () => {
  test('in Ruhe: „Heute · Mi 4.“ auf genau einer Seite (je Seite gezählt), „seit Mo 09:00“; Folgewoche ohne Abschnitte; ganz lesbar', async ({ page }) => {
    await heuteScene(page);
    // the pager mounts its neighbours after a rest: the weeks before and after
    await expect.poll(async () => Object.keys(await framesPerPage(page)).sort(), { timeout: 10_000 }).toEqual(expect.arrayContaining([HEUTE_PREV_WEEK, HEUTE_WEEK, HEUTE_NEXT_WEEK]));
    const pages = await framesPerPage(page);
    for (const [week, n] of Object.entries(pages)) expect(n, `${week}: frame „Heute“ and today’s mark`).toEqual(week === HEUTE_WEEK ? { frames: 1, today: 1 } : { frames: 0, today: 0 });
    await expect(page.locator(PHONE_FRAME)).toHaveText(HEUTE_FRAME_LABEL);
    expect(await inPhoneFrame(page, 'Arzt anrufen'), 'Wednesday in „Heute“').toBe(true);
    expect(await inPhoneFrame(page, 'Steuer abgeben'), 'the open Monday task in „Heute“').toBe(true);
    const frame = await box(page, PHONE_FRAME);
    for (const title of ['Müll raus', 'Elternabend', 'Wäsche', 'Bücher zurück']) expect((await boxOf(phoneCard(page, HEUTE_WEEK, title))).y, `${title} in „Allgemein“`).toBeGreaterThan(frame.y + frame.h - 0.5);
    // „seit Mo“ as on the board: the start of its time, the whole time in the assistive text
    const mo = phoneCard(page, HEUTE_WEEK, 'Steuer abgeben');
    await expect(mo).toContainText('seit Mo 09:00');
    await expect(mo).toHaveAttribute('aria-label', /, seit Montag 09:00–10:00,/);
    await expect(phoneCard(page, HEUTE_WEEK, 'Arzt anrufen')).not.toContainText('seit');
    await expect(phoneCard(page, HEUTE_WEEK, 'Elternabend')).toContainText('Mo 18:00');
    await expectLesbar(page.locator(PHONE_FRAME).getByText(HEUTE_FRAME_LABEL), {
      ausnahme: [
        { pruefung: 'breite', grund: TURNED },
        { pruefung: 'zeichen', grund: TURNED },
        { pruefung: 'trennung', grund: TURNED },
      ],
    });
    await expectLesbar(mo.getByText('seit Mo 09:00'));
    await page.screenshot({ path: test.info().outputPath('heute-handy-ruhe.png'), clip: { x: 0, y: Math.max(0, frame.y - 70), width: 390, height: Math.min(420, frame.h + 330) } });
    // the next week: „Alltag“ without compartments, its card right under the head
    await page.getByRole('button', { name: 'Folgewoche' }).first().tap();
    await expect.poll(() => headWeek(page)).toBe('KW 46');
    await page.waitForTimeout(500);
    expect((await framesPerPage(page))[HEUTE_NEXT_WEEK]).toEqual({ frames: 0, today: 0 });
    const head = await boxOf(page.locator(PAGE(HEUTE_NEXT_WEEK)).getByRole('button', { name: /^Alltag, / }));
    const next = await boxOf(phoneCard(page, HEUTE_NEXT_WEEK, 'Geschenk kaufen'));
    expect(next.y - (head.y + head.height), 'KW 46: the card right under the head (no frame above it)').toBeLessThan(12);
  });

  test('Zug aus „Allgemein“ nach „Heute“ → Datum heute; zurück nach „Allgemein“ → Datum weg, Toast, Rückgängig', async ({ page }) => {
    await heuteScene(page);
    const cdp = await page.context().newCDPSession(page);
    try {
      await gripDrag(page, cdp, await gripOf(page, 'Bücher zurück'), async () => center(await box(page, PHONE_FRAME)));
      await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBe(HEUTE_DATE);
      expect((await storedHeuteItem(page, 'h-free'))?.slotId, 'no reference is stored for „Heute“').toBeUndefined();
      await expect.poll(() => inPhoneFrame(page, 'Bücher zurück'), { message: 'the card stands in „Heute“' }).toBe(true);
      // back: onto Thursday's card in „Allgemein“
      await gripDrag(page, cdp, await gripOf(page, 'Bücher zurück'), async () => center(await box(page, `${PAGE(HEUTE_WEEK)} [role="button"][aria-label^="Wäsche"]`)));
    } finally {
      await cdp.detach();
    }
    await expect(toast(page)).toContainText('Aus Fach „Heute“ genommen · Datum entfernt');
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBeUndefined();
    expect(await inPhoneFrame(page, 'Bücher zurück'), 'below the frame, in „Allgemein“').toBe(false);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBe(HEUTE_DATE);
    // the other cards kept their dates
    expect((await storedHeuteItem(page, 'h-mo'))?.date).toBe(HEUTE_MONDAY);
    expect((await storedHeuteItem(page, 'h-do'))?.date).toBe(HEUTE_THURSDAY);
  });

  // r14-nf (Robin N305 „rechts nächste Woche“; L-78): the next week lies at the right edge by default, as before r14-hw
  test('Zug über die rechte Kante in die nächste Woche: landet in deren „Alltag“ ohne Abschnitte (Datum eine Woche weiter)', async ({ page }) => {
    await heuteScene(page);
    const from = await gripOf(page, 'Arzt anrufen');
    const cdp = await page.context().newCDPSession(page);
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      // r14-ks (L-78): held at the body's left part the finger starts outside the right edge zone; to the right edge and dwell
      for (let i = 1; i <= 14; i++) {
        await touch(cdp, 'touchMove', { x: from.x + ((385 - from.x) * i) / 14, y: from.y });
        await page.waitForTimeout(16);
      }
      // the edge pages once (checked per frame): released at once, still in the zone – the drop goes to the week after the flip, at
      // the finger there (r14-gf3: a release during the flip waits for the new page); a second flip never comes (one per visit)
      await page.waitForFunction(() => /KW \d+/.exec(document.querySelector<HTMLElement>('[role="button"][aria-label="Vorwoche"]')?.parentElement?.innerText ?? '')?.[0] === 'KW 46', null, { polling: 'raf', timeout: 3000 });
      await touch(cdp, 'touchEnd');
    } finally {
      await cdp.detach();
    }
    await expect.poll(async () => storedHeuteItem(page, 'h-mi')).toMatchObject({ week: HEUTE_NEXT_WEEK, date: '2026-11-11', columnId: HEUTE_COLUMN });
    expect((await storedHeuteItem(page, 'h-mi'))?.slotId).toBeUndefined();
    await page.waitForTimeout(600);
    expect((await framesPerPage(page))[HEUTE_NEXT_WEEK], 'KW 46: no compartment').toEqual({ frames: 0, today: 0 });
    await expect(phoneCard(page, HEUTE_NEXT_WEEK, 'Arzt anrufen')).toBeVisible();
    await expect(phoneCard(page, HEUTE_NEXT_WEEK, 'Arzt anrufen')).not.toContainText('seit');
  });

  test('Render-Probe: über „Heute“ und „Allgemein“ ziehen rendert nichts; das Ablegen rendert die Seite (Gegenfall)', async ({ page }) => {
    const names = ['MobilePageImpl', 'SectionImpl', 'SubSectionImpl', 'MobileCardImpl', 'GapSlot', 'TrailingShift', 'DragLayer'];
    await installRenderCounter(page, names);
    await heuteScene(page);
    const from = await gripOf(page, 'Bücher zurück');
    const cdp = await page.context().newCDPSession(page);
    let during: Record<string, number> = {};
    try {
      await touch(cdp, 'touchStart', from);
      expect(await holdUntilLifted(page), 'the hold lifts the card').toBe(true);
      // the lift renders once (ghost, hidden source) – count from here on
      await touch(cdp, 'touchMove', { x: from.x, y: from.y - 4 });
      await page.waitForTimeout(400);
      expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(15);
      const frame = center(await box(page, PHONE_FRAME));
      const thursday = center(await box(page, `${PAGE(HEUTE_WEEK)} [role="button"][aria-label^="Wäsche"]`));
      let at: Point = { x: from.x, y: from.y - 4 };
      for (const to of [frame, thursday, frame]) {
        for (let i = 1; i <= 20; i++) {
          await touch(cdp, 'touchMove', { x: at.x + ((to.x - at.x) * i) / 20, y: at.y + ((to.y - at.y) * i) / 20 });
          await page.waitForTimeout(16);
        }
        await page.waitForTimeout(300);
        at = to;
      }
      // once more onto the frame as it stands now (the gap moved it)
      await touch(cdp, 'touchMove', center(await box(page, PHONE_FRAME)));
      await page.waitForTimeout(400);
      during = await readRenderCount(page);
      await touch(cdp, 'touchEnd');
    } finally {
      await cdp.detach();
    }
    expect(during, `renders while dragging ${JSON.stringify(during)}`).toEqual(Object.fromEntries([['commits', 0], ...names.map((n) => [n, 0])]));
    await expect.poll(async () => (await storedHeuteItem(page, 'h-free'))?.date).toBe(HEUTE_DATE);
    await expect.poll(async () => (await readRenderCount(page)).commits, 'the drop renders the page').toBeGreaterThan(0);
    expect((await readRenderCount(page)).MobilePageImpl, 'the page renders with the commit').toBeGreaterThan(0);
  });

  test('Details eines Kasterls in „Heute“ ohne Fach-Chips; Gegenfall: „Skript lesen“ in einer Spalte mit eigenen Fächern zeigt sie', async ({ page }) => {
    await heuteScene(page, ownSlotsData());
    await phoneCard(page, HEUTE_WEEK, 'Arzt anrufen').tap();
    await expect(page).toHaveURL(/\/item\//);
    await expect(page.getByRole('button', { name: 'Alltag', exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Fach: / })).toHaveCount(0);
    await page.goBack();
    await expect(page).not.toHaveURL(/\/item\//);
    await page.waitForTimeout(600);
    await phoneCard(page, HEUTE_WEEK, 'Skript lesen').tap();
    await expect(page).toHaveURL(/\/item\//);
    await expect(page.getByRole('button', { name: 'Fach: Vorlesung' })).toHaveAttribute('aria-pressed', 'true');
    expect(await page.getByRole('button', { name: /^Fach: / }).count()).toBe(3);
  });

  test('Spalten-Manager: die Karte „Heute“ ganz lesbar und 44 px; die Wahl legt das Fach sofort an', async ({ page }) => {
    await heuteScene(page);
    await gotoReady(page, '/settings');
    // r13-fk1 (FK1-E5): the phone's trigger „Fächer“ and its sheet (before: one button „Fächer und Kategorien“)
    await page.getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    const card = page.getByRole('radio', { name: 'Heute', exact: true });
    await card.scrollIntoViewIfNeeded();
    await expectTouchZiel(card);
    await expectLesbar(card.getByText('Ein Fach für heute, nur in dieser Woche', { exact: true }));
    const vw = page.viewportSize()!.width;
    const b = await boxOf(card);
    expect(b.x + b.width, 'the card fits the phone').toBeLessThanOrEqual(vw);
    await card.tap();
    await expect(toast(page)).toContainText('Fächer: Heute');
    await expect(card).toHaveAttribute('aria-checked', 'true');
    await expectLesbar(page.getByText(TODAY_MORE, { exact: true }));
    await card.screenshot({ path: test.info().outputPath('heute-karte-handy.png') });
  });
});

// --- mouse ---------------------------------------------------------------------------------------------------------------------

const boardCard = (id: string) => `${SCENE} [data-itemid="${id}"][data-inline="1"]`;
const BOARD_FRAME = `${SCENE} [data-slotframe="${HEUTE_WEEK}/${HEUTE_COLUMN}/${HEUTE_SLOT}"]`;

/** Does the board card stand in the frame „Heute“ of KW 45? */
async function inBoardFrame(page: Page, selector: string): Promise<boolean> {
  const f = await box(page, BOARD_FRAME);
  const c = await box(page, selector);
  return c.y >= f.y - 0.5 && c.y + c.h <= f.y + f.h + 0.5;
}

/** Per rendered board row: the frames of column `col` (their texts). */
async function boardFrames(page: Page, col: string): Promise<Record<string, string[]>> {
  return page.evaluate(
    ({ scene, col }) => {
      const out: Record<string, string[]> = {};
      for (const row of document.querySelectorAll(`${scene} [data-boardweek]`)) {
        const week = row.getAttribute('data-boardweek') ?? '';
        out[week] = [...row.querySelectorAll(`[data-slotframe^="${week}/${col}/"]`)].map((f) => (f.textContent ?? '').trim());
      }
      return out;
    },
    { scene: SCENE, col },
  );
}

async function storedColumn(page: Page, id: string): Promise<{ slots?: { id: string; label: string; weekday?: number }[]; slotMode?: string } | undefined> {
  return page.evaluate(
    (key) =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const g = db.transaction('columns', 'readonly').objectStore('columns').get(key);
          g.onsuccess = () => {
            resolve(g.result);
            db.close();
          };
          g.onerror = () => reject(g.error);
        };
      }),
    id,
  );
}

// r13-gk3 (SPEZ N187 §3.3): on through the menu „Ansicht“, off with „Fertig“ – `editButton` is „Fertig“ (only while the mode runs)
const editButton = (page: Page) => fertigKnopf(page);
// r13-fk1 (FK1-E1, FK1-E2): the half „Fächer“ of the row and its window „Fächer · <Spalte>“ (before: „Fächer und Kategorien“)
const dialogOf = (page: Page) => page.getByRole('dialog', { name: /^Fächer · / });

async function openWindow(page: Page, column: string): Promise<Locator> {
  if ((await editButton(page).count()) === 0) await spaltenBearbeitenUmschalten(page);
  await page.waitForTimeout(300);
  await page.locator(SCENE).getByRole('button', { name: `Fächer von „${column}“ bearbeiten`, exact: true }).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

const detailCard = (page: Page) => page.locator(`${SCENE} [data-detailcard]`);
const calItem = (page: Page, id: string) => page.locator(`${SCENE} [data-calpage="current"] [data-itemid="${id}"]`).filter({ visible: true }).first();

/** A free point in a day's all-day cell of the calendar's current page („Do 5“). */
async function allDayPoint(page: Page, day: string): Promise<Point> {
  const head = await boxOf(page.locator(`${SCENE} [data-calpage="current"] [aria-label^="${day}"]`).first());
  const x = head.x + head.width / 2;
  for (let y = head.y + head.height + 4; y < head.y + head.height + 90; y += 4) {
    const free = await page.evaluate(({ px, py }) => !!document.elementFromPoint(px, py)?.closest('[data-calfree]'), { px: x, py: y });
    if (free) return { x, y };
  }
  throw new Error(`keine freie Ganztägig-Zelle am ${day}`);
}

test.describe('Fach „Heute“: Details, Detailkarte, Tastatur, Wahl der Art (Maus 1440)', { tag: ['@desktop', '@faecher'] }, () => {
  test('Details in einer Heute-Spalte ohne Fach-Chips; Gegenfall: eine Spalte mit eigenen Fächern zeigt sie', { tag: '@board' }, async ({ page }) => {
    await heuteScene(page, ownSlotsData());
    const details = page.locator('[data-panel="details"]');
    await page.locator(boardCard('h-mi')).click();
    await expect(details.getByRole('button', { name: 'Mittwoch, 4. November' })).toHaveAttribute('aria-pressed', 'true');
    await expect(details.getByRole('button', { name: /^Fach: / })).toHaveCount(0);
    await page.locator(boardCard('u-1')).click();
    await expect(details.getByRole('button', { name: 'Fach: Vorlesung' })).toHaveAttribute('aria-pressed', 'true');
    expect(await details.getByRole('button', { name: /^Fach: / }).count(), 'Allgemein, Vorlesung, Übung').toBe(3);
  });

  test('Detailkarte im Kalender: der Chip „Spalte“ nennt nur die Spalte, sein Menü ohne Fächer; Gegenfall „Skript lesen“', { tag: '@kalender' }, async ({ page }) => {
    await heuteScene(page, ownSlotsData());
    await gotoReady(page, '/calendar');
    await expect(calItem(page, 'h-mi')).toBeVisible();
    await calItem(page, 'h-mi').click();
    await expect(detailCard(page)).toHaveAttribute('data-detailcard', 'h-mi');
    const chip = detailCard(page).getByRole('button', { name: /^Spalte: / });
    await expect(chip).toHaveAccessibleName('Spalte: Alltag');
    await chip.click();
    await expect(page.getByRole('menuitemradio', { name: /^Alltag/ })).toBeVisible();
    await expect(page.getByRole('menuitemradio', { name: /^(Allgemein|Heute)$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    for (let i = 0; i < 3 && (await detailCard(page).count()) > 0; i++) await page.keyboard.press('Escape');
    await page.waitForTimeout(450);
    // counter case: a column with compartments of its own offers them in the same menu (r14-kg2: the chip names the column only,
    // the compartment has its own row „Fach“ in the card)
    await calItem(page, 'u-1').click();
    await expect(detailCard(page)).toHaveAttribute('data-detailcard', 'u-1');
    await detailCard(page).getByRole('button', { name: 'Spalte: Uni', exact: true }).click();
    await expect(page.getByRole('menuitemradio', { name: /^Allgemein/ })).toBeVisible();
    await expect(page.getByRole('menuitemradio', { name: /^Übung/ })).toBeVisible();
  });

  test('Tastatur: Leertaste hebt, die Pfeile erreichen „Heute“ (Datum heute); aus KW 44 nach unten in „Heute“, aus KW 46 nach oben nach „Allgemein“', { tag: '@board' }, async ({ page }) => {
    await heuteScene(page);
    // Thursday's card from „Allgemein“ (third there) up into „Heute“: three steps
    await page.locator(boardCard('h-do')).focus();
    await page.keyboard.press('Space');
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await expect.poll(async () => (await storedHeuteItem(page, 'h-do'))?.date).toBe(HEUTE_DATE);
    await expect.poll(() => inBoardFrame(page, boardCard('h-do'))).toBe(true);
    // from the week before, down: into the first section of KW 45 – „Heute“ (the week moves, then today)
    await page.locator(boardCard('h-prev')).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect.poll(async () => storedHeuteItem(page, 'h-prev')).toMatchObject({ week: HEUTE_WEEK, date: HEUTE_DATE });
    // from the week after, up: into the last section of KW 45 – „Allgemein“, no date (KW 46 itself has no compartment)
    await page.locator(boardCard('h-next')).focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Space');
    await expect.poll(async () => (await storedHeuteItem(page, 'h-next'))?.week).toBe(HEUTE_WEEK);
    expect((await storedHeuteItem(page, 'h-next'))?.date).toBeUndefined();
    expect(await inBoardFrame(page, boardCard('h-next'))).toBe(false);
  });

  test('Wahl „Heute“ im Board-Fenster: Frage beim Wechsel von „Eigene“, danach „Heute“ nur in KW 45; Rückgängig', { tag: '@board' }, async ({ page }) => {
    await heuteScene(page, ownSlotsData());
    const dialog = await openWindow(page, 'Uni');
    await dialog.getByRole('radio', { name: 'Heute', exact: true }).click();
    const ask = dialog.getByRole('alert');
    await expect(ask).toContainText(
      'Zu „Heute“ wechseln? Die Fächer „Vorlesung“ und „Übung“ gehen, neu ist das Fach „Heute“ in der aktuellen Woche. Was das heutige Datum trägt oder seit einem früheren Tag dieser Woche offen ist, steht dort. Datum und Zeit bleiben.',
    );
    expect((await storedColumn(page, UNI_COLUMN))?.slotMode, 'nothing stored before the answer').toBeUndefined();
    await ask.getByRole('button', { name: 'Wechseln', exact: true }).click();
    await expect.poll(async () => (await storedColumn(page, UNI_COLUMN))?.slotMode).toBe('today');
    expect((await storedColumn(page, UNI_COLUMN))?.slots?.map((s) => s.label)).toEqual(['Heute']);
    await expect(dialog.getByRole('radio', { name: 'Heute', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect(dialog.getByText(TODAY_MORE, { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Fertig' }).click();
    await spaltenBearbeitenUmschalten(page);
    await expect.poll(async () => (await boardFrames(page, UNI_COLUMN))[HEUTE_WEEK]).toEqual([HEUTE_FRAME_LABEL]);
    const rows = await boardFrames(page, UNI_COLUMN);
    for (const week of Object.keys(rows)) if (week !== HEUTE_WEEK) expect(rows[week], `${week}: no frame`).toEqual([]);
    expect((await storedHeuteItem(page, 'u-1'))?.slotId, 'the reference goes with the kind').toBeUndefined();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedColumn(page, UNI_COLUMN))?.slots?.map((s) => s.label)).toEqual(['Vorlesung', 'Übung']);
    expect((await storedColumn(page, UNI_COLUMN))?.slotMode).toBeUndefined();
    await expect.poll(async () => (await storedHeuteItem(page, 'u-1'))?.slotId).toBe('s-vl');
  });

  test('Wahl „Heute“ im Spalten-Manager: ohne Fächer sofort angelegt (ein Rückgängig-Eintrag), im Board nur in KW 45', { tag: '@board' }, async ({ page }) => {
    await heuteScene(page);
    await gotoReady(page, '/settings');
    await page.getByRole('button', { name: 'Fächer und Kategorien von „Sport“ bearbeiten' }).click();
    await page.getByRole('radio', { name: 'Heute', exact: true }).click();
    await expect(toast(page)).toContainText('Fächer: Heute');
    await expect.poll(async () => storedColumn(page, SPORT_COLUMN)).toMatchObject({ slotMode: 'today', slots: [{ label: 'Heute' }] });
    await expect(page.getByText(TODAY_MORE, { exact: true })).toBeVisible();
    await gotoReady(page, '/');
    await expect.poll(async () => (await boardFrames(page, SPORT_COLUMN))[HEUTE_WEEK]).toEqual([HEUTE_FRAME_LABEL]);
    const rows = await boardFrames(page, SPORT_COLUMN);
    for (const week of Object.keys(rows)) if (week !== HEUTE_WEEK) expect(rows[week], `${week}: no frame`).toEqual([]);
  });

  test('Kalender: am heutigen Tag angelegt steht im Board in „Heute“; ein Zug aus „Heute“ auf morgen gibt das Datum von morgen, dann „Allgemein“', { tag: ['@kalender', '@board'] }, async ({ page }) => {
    // „Alltag“ first: the calendar creates in the first visible column
    await heuteScene(page, ownSlotsData(true));
    await gotoReady(page, '/calendar');
    await expect(calItem(page, 'h-mi')).toBeVisible();
    // 1) a task in Wednesday's all-day row (today) – r14-al2 (E51; L-78 with N283): the click chooses the place, „Aufgabe“ creates
    const spot = await allDayPoint(page, 'Mi 4');
    await anlegenAmOrt(page, spot);
    // the new task's card (the state after a click, KD3/KD4): its column and its day
    await expect(detailCard(page).getByRole('button', { name: 'Spalte: Alltag', exact: true })).toBeVisible();
    await expect(detailCard(page).getByRole('button', { name: 'Tag oder Woche: Mittwoch, 4. November' })).toBeVisible();
    const newId = await detailCard(page).getAttribute('data-detailcard');
    for (let i = 0; i < 3 && (await detailCard(page).count()) > 0; i++) await page.keyboard.press('Escape');
    await expect(detailCard(page)).toHaveCount(0);
    await expect.poll(async () => storedHeuteItem(page, newId!), { message: 'the new task, stored' }).toMatchObject({ columnId: HEUTE_COLUMN, date: HEUTE_DATE, week: HEUTE_WEEK });
    const created = { id: newId! };
    // 2) Wednesday's card („Heute“) dragged onto Thursday's all-day row: tomorrow's date
    const from = await boxOf(calItem(page, 'h-mi'));
    await mouseDrag(page, { x: from.x + Math.min(24, from.width / 3), y: from.y + from.height / 2 }, await allDayPoint(page, 'Do 5'), { steps: 24 });
    await expect.poll(async () => (await storedHeuteItem(page, 'h-mi'))?.date).toBe(HEUTE_THURSDAY);
    // the board: the new task in „Heute“, Wednesday's card (now Thursday) in „Allgemein“; the Monday appointment stays out of it
    await gotoReady(page, '/');
    await expect(page.locator(BOARD_FRAME)).toBeVisible();
    expect(await inBoardFrame(page, boardCard(created!.id)), 'created today: in „Heute“').toBe(true);
    expect(await inBoardFrame(page, boardCard('h-mi')), 'moved to tomorrow: in „Allgemein“').toBe(false);
    // r14-gf9 (Robin N220): Thursday is tomorrow – the board says „morgen“ (before: „Do“)
    await expect(page.locator(boardCard('h-mi'))).toContainText('morgen');
    expect(await inBoardFrame(page, boardCard('h-mo-event')), 'appointments never stay in „Heute“').toBe(false);
  });
});

test.describe('Fach „Heute“: die Karte der Wahl am iPad (820, Finger)', { tag: ['@ipad', '@faecher'] }, () => {
  test('im Board-Fenster: „Heute“ am Ende, ganz lesbar, 44 px', async ({ page }) => {
    await heuteScene(page);
    if ((await editButton(page).count()) === 0) await spaltenBearbeitenUmschalten(page);
    await page.waitForTimeout(300);
    await page.locator(SCENE).getByRole('button', { name: 'Fächer von „Sport“ bearbeiten', exact: true }).tap();
    const dialog = dialogOf(page);
    await expect(dialog).toBeVisible();
    expect(await dialog.getByRole('radio').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual(['Eigene', 'Projekt', 'Wochentage', 'Heute']);
    const card = dialog.getByRole('radio', { name: 'Heute', exact: true });
    await expectTouchZiel(card);
    await expectLesbar(card.getByText('Ein Fach für heute, nur in dieser Woche', { exact: true }));
    await card.screenshot({ path: test.info().outputPath('heute-karte-ipad.png') });
  });
});
