// kasterl-hoehe (r13-kh1, Auftrag runde13-feinschliff Paket KH1 Anf. 4 bis 7; Robin N162 V528 „bei großem Bildschirm … eine
// gewisse Höhe Standardhöhe festzulegen … wenn ich es in ein Fach lege … kann es wieder angebracht sein … robust gegen
// verschiedenste“): the rest height of the board cards (KH1-E2 to KH1-E4, core/layout/restHeight).
// - Large layout (the density „kompakt“ with the mouse from 1024 px): every card of a cell without compartment frames is at least
//   R1 = 48 px tall, a raised card shows title and meta line in its middle (KH1-E3); a cell with frames keeps its heights.
// - Small layouts (iPad 820 and 1180, the phone, 900 px with the mouse, the touch with the density „kompakt“ chosen): ± 0 px.
// - Drag (mouse, iPad) and keyboard lift between a cell with frames and one without: the ghost as tall as the card shown at the
//   lift and unchanged over the frames, gap and landing place as tall as the card after the drop, no neighbour moves at the release.
// - Matrix (requirement 5): contents × layouts – nothing cut, nothing covered, each card as tall as its rule says, nothing moves
//   after the first paint.
// Scene: three columns written to the database – „Freunde“ (plain), „Sport“ with the compartments „Kraft“ and „Ausdauer“, „Medizin“
// (plain) – and their cards of KW 41 (Friday 2026-10-09).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { cardNoteLineHeight } from '../../src/core/layout/cardNote';
import { cardHeight, DENSITY, type Density } from '../../src/core/layout/density';
import { routineExtraHeight } from '../../src/core/layout/routineCard';
import { boxOf, expect, gotoReady, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const R1 = cardHeight(1, true, 'compact');

const COLUMNS = [
  { id: 'kh-f', name: 'Freunde', colorKey: 'violet', order: 0 },
  {
    id: 'kh-s',
    name: 'Sport',
    colorKey: 'green',
    order: 1,
    slots: [
      { id: 'kh-kraft', label: 'Kraft' },
      { id: 'kh-ausd', label: 'Ausdauer' },
    ],
  },
  { id: 'kh-m', name: 'Medizin', colorKey: 'red', order: 2 },
].map((c) => ({ ...c, createdAt: T, updatedAt: T }));

let n = 0;
const it = (id: string, columnId: string, title: string, extra: object = {}) => ({ id, title, columnId, week: W41, sortKey: `a${(++n).toString(36).padStart(2, '0')}`, createdAt: T, updatedAt: T, ...extra });
const ITEMS = [
  it('kh-kino', 'kh-f', 'Kino'),
  it('kh-konzert', 'kh-f', 'Konzert mit Tim', { date: '2026-10-10', start: '20:00', end: '22:00' }),
  it('kh-brunch', 'kh-f', 'Brunch planen'),
  it('kh-steuer', 'kh-f', 'Steuerunterlagen für das ganze letzte Jahr zusammensuchen, sortieren und für die Beraterin abheften'),
  it('kh-hanteln', 'kh-s', 'Hanteln', { slotId: 'kh-kraft' }),
  it('kh-dehnen', 'kh-s', 'Dehnen', { slotId: 'kh-ausd' }),
  it('kh-band', 'kh-s', 'Laufband'),
  it('kh-rezept', 'kh-m', 'Rezept holen'),
  it('kh-blut', 'kh-m', 'Blutbild', { date: '2026-10-08' }),
];

/** The matrix's contents (requirement 5) beside the scene's: long titles, a word longer than a line, signs, done, past. */
const MATRIX_ITEMS = [
  it('kh-vier', 'kh-m', 'Ein Titel über vier Zeilen, damit das Kasterl sehr hoch wird und trotzdem nichts abgeschnitten oder überdeckt erscheint, auch nicht ganz am Ende'),
  it('kh-wort', 'kh-f', 'Donaudampfschifffahrtsgesellschaftskapitänsmütze'),
  it('kh-dauer', 'kh-f', 'Präsentation', { durationMin: 60, labelId: 'kh-lab' }),
  it('kh-notiz', 'kh-m', 'Apotheke', { note: 'Nasenspray und Pflaster' }),
  it('kh-fertig', 'kh-f', 'Geschenk besorgt', { doneAt: T - 3600_000 }),
  it('kh-vorbei', 'kh-m', 'Zahnarzt', { kind: 'event', date: '2026-10-06', start: '08:30', end: '09:15' }),
];
/**
 * R13-KH1-B4: the matrix's cells of the other kinds of compartments – a project column with stages and a column of the kind „Heute“
 * (as setColumnSlots stores them): cells with frames, no rest height (H-102 point 4). Only in the large layouts' matrix (1440, 1024
 * with the mouse), where the rest height applies; the small layouts keep their three columns.
 */
const MATRIX_COLUMNS = [
  {
    id: 'kh-p',
    name: 'Projekte',
    colorKey: 'blue',
    order: 3,
    slotMode: 'stages',
    slots: [
      { id: 'kh-p-plan', label: 'Plan' },
      { id: 'kh-p-tun', label: 'Tun' },
      { id: 'kh-p-fertig', label: 'Fertig' },
    ],
  },
  { id: 'kh-h', name: 'Alltag', colorKey: 'petrol', order: 4, slotMode: 'today', slots: [{ id: 'kh-h-heute', label: 'Heute' }] },
].map((c) => ({ ...c, createdAt: T, updatedAt: T }));
const MATRIX_KIND_ITEMS = [
  it('kh-plan', 'kh-p', 'Konzept', { slotId: 'kh-p-plan' }),
  it('kh-tun', 'kh-p', 'Bauen', { slotId: 'kh-p-tun' }),
  it('kh-heute', 'kh-h', 'Arzt anrufen', { date: '2026-10-09' }),
  it('kh-ohne', 'kh-h', 'Wäsche'),
];
const LABELS = [{ id: 'kh-lab', name: 'Arbeit', icon: 'star', columnId: 'kh-f', order: 0, createdAt: T, updatedAt: T }];
const weekly = (id: string, title: string, over: object = {}) => ({ id, seriesId: id, title, columnId: 'kh-f', unit: 'week', every: 1, from: '2026-09-14', createdAt: 1, updatedAt: 1, ...over });
const MATRIX_RULES = [
  weekly('kh-ra', 'Wocheneinkauf', { weekdays: [6], start: '10:00', end: '11:00', columnId: 'kh-m' }),
  weekly('kh-rc', 'Laufen', { weekdays: [1, 3, 5], counts: true, goal: { target: 12, since: '2026-09-14', atGoal: 'continue' } }),
  weekly('kh-re', 'Chor', { kind: 'event', weekdays: [2, 4], start: '18:00', end: '19:00', columnId: 'kh-s' }),
];

type Rect = { x: number; y: number; width: number; height: number };

/** The scene in the database (columns, cards, labels, rules), then the board loads again (`query`: e.g. `?hud=1`). */
async function scene(page: Page, opts: { matrix?: boolean; kinds?: boolean; query?: string } = {}): Promise<void> {
  const kinds = !!opts.matrix && !!opts.kinds;
  await gotoReady(page, '/');
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['columns', 'items', 'labels', 'recurrences', 'recurrence_days'], 'readwrite');
          for (const s of ['columns', 'items', 'labels', 'recurrences', 'recurrence_days']) tx.objectStore(s).clear();
          for (const r of a.columns) tx.objectStore('columns').put(r);
          for (const r of a.items) tx.objectStore('items').put(r);
          for (const r of a.labels) tx.objectStore('labels').put(r);
          for (const r of a.rules) tx.objectStore('recurrences').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { columns: kinds ? [...COLUMNS, ...MATRIX_COLUMNS] : COLUMNS, items: opts.matrix ? [...ITEMS, ...MATRIX_ITEMS, ...(kinds ? MATRIX_KIND_ITEMS : [])] : ITEMS, labels: opts.matrix ? LABELS : [], rules: opts.matrix ? MATRIX_RULES : [] },
  );
  await gotoReady(page, `/${opts.query ?? ''}`);
  await expect(page.locator(`${SCENE} [data-cardtitle]`, { hasText: /^Kino$/ }).first()).toBeVisible({ timeout: 30_000 });
  if (opts.matrix) await expect(page.locator(`${SCENE} [data-cardtitle]`, { hasText: /^Laufen$/ }).first()).toBeAttached({ timeout: 30_000 });
  await page.waitForTimeout(400);
}


/** A board card (the focusable wrapper with the card's box); on the phone at the touch the card view itself. */
function card(page: Page, id: string): Locator {
  return page.locator(`${SCENE} [data-itemid="${id}"]`).first();
}

/** Box of the card, its title, its circle (the face) and the centre of title and meta line together (the content). */
async function facts(page: Page, id: string): Promise<{ card: Rect; title: Rect; content: number; circle: number | null; titleTop: number }> {
  const c = card(page, id);
  await c.scrollIntoViewIfNeeded();
  return c.evaluate((el, itemId) => {
    const rect = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    };
    // the card view's body: the title, then the lines after it (note line, meta line; a routine's empty room left out)
    const root = el.hasAttribute('data-itemid') ? el.firstElementChild! : el;
    const title = el.querySelector('[data-cardtitle]')!;
    const body = [...root.children].find((ch) => ch.contains(title))!;
    const kids = [...body.children];
    const at = kids.findIndex((k) => k.contains(title));
    const after = kids.slice(at + 1).filter((k) => k.getBoundingClientRect().height > 0 && (k.children.length > 0 || (k.textContent ?? '') !== ''));
    const t = rect(title);
    const bottom = after.length > 0 ? after[after.length - 1].getBoundingClientRect().bottom : t.y + t.height;
    const wrap = el.closest('[style*="translate"]') ?? el.parentElement!;
    const face = wrap.querySelector(`[data-checkfor="${itemId}"] > div`) ?? wrap.querySelector('[data-checkfor] > div') ?? wrap.querySelector('[data-eventmark] svg');
    const fr = face?.getBoundingClientRect();
    return { card: rect(el), title: t, content: (t.y + bottom) / 2, circle: fr ? fr.top + fr.height / 2 : null, titleTop: t.y - el.getBoundingClientRect().top };
  }, id);
}

/**
 * Every card in the active scene with its box, `y` from the top of its week's row (for „no neighbour moves“: a lift by the
 * keyboard and the drag's edge scroll the board – what counts is the place in the row).
 */
async function allBoxes(page: Page, except = ''): Promise<Record<string, Rect>> {
  return page.evaluate(
    ({ scene, skip }) => {
      const out: Record<string, { x: number; y: number; width: number; height: number }> = {};
      for (const el of document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)) {
        const id = el.getAttribute('data-itemid') ?? '';
        if (id === skip) continue;
        const r = el.getBoundingClientRect();
        const row = el.closest('[data-boardweek]')?.getBoundingClientRect();
        if (r.width > 0) out[id] = { x: r.left, y: r.top - (row?.top ?? 0), width: r.width, height: r.height };
      }
      return out;
    },
    { scene: SCENE, skip: except },
  );
}

/** Scroll the board so that the row of `week` stands at `top` (away from the head and the edge's auto-scroll). */
async function boardAnchor(page: Page, week: string, top: number): Promise<void> {
  await page.evaluate(
    ({ scene, w, y0 }) => {
      const row = document.querySelector(`${scene} [data-boardweek="${w}"]`);
      if (!row) throw new Error(w);
      let el = row.parentElement;
      while (el && !(el.scrollHeight > el.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      if (!el) throw new Error('no scroll area');
      el.scrollTop += row.getBoundingClientRect().top - y0;
    },
    { scene: SCENE, w: week, y0: top },
  );
  await page.waitForTimeout(500);
}

function expectUnmoved(before: Record<string, Rect>, after: Record<string, Rect>, what: string): void {
  for (const [id, b] of Object.entries(before)) {
    const a = after[id];
    if (!a) continue;
    expect(Math.abs(a.y - b.y) + Math.abs(a.x - b.x) + Math.abs(a.height - b.height), `${what}: ${id} stays (± 1 px)`).toBeLessThanOrEqual(1);
  }
}

/** The lifted ghost's box without its transform (tilt, lift scale, place). */
async function ghostBox(page: Page): Promise<Rect> {
  const ghost = page.locator('[data-dragghost]');
  await expect.poll(() => ghost.evaluate((g) => Number(getComputedStyle(g).opacity))).toBeGreaterThan(0.9);
  return ghost.evaluate((g) => {
    const old = g.style.transform;
    g.style.transform = 'none';
    try {
      const r = g.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    } finally {
      g.style.transform = old;
    }
  });
}

/** The middle of a compartment frame of „Sport“ in KW 41 (`label`), or of a plain cell's card (`over`). */
async function frameCentre(page: Page, slotId: string): Promise<Point> {
  const b = await boxOf(page.locator(`${SCENE} [data-slotframe="${W41}/kh-s/${slotId}"]`));
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** The expected height of a card by the rule: its own (title lines, meta line, extra rows) and, in a plain cell, the rest height. */
function ruleHeight(o: { lines: number; meta: boolean; extra: number; density: Density; rest: number }): number {
  return Math.max(o.rest, cardHeight(o.lines, o.meta, o.density, o.extra));
}

/** A drag by the mouse: press at `from`, lift with four small moves, then `steps` moves to `to`; returns without releasing. */
async function mouseLift(page: Page, from: Point, to: Point, steps = 24): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(from.x + i, from.y + i);
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(350);
}

async function grab(page: Page, id: string): Promise<Point> {
  const b = await boxOf(card(page, id));
  return { x: b.x + Math.min(40, b.width / 4), y: b.y + b.height / 2 };
}

test.describe('kasterl-hoehe · 1440 Maus: Ruhehöhe nur in Zellen ohne Fächer, Inhalt mittig', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('jedes Kasterl einer Zelle ohne Fächer mindestens R1 = 48 px, angehoben mit Titel und Meta-Zeile auf seiner Mitte; im Fach ± 0 px', async ({ page }) => {
    await scene(page);
    const m = DENSITY.compact;
    // plain cells: one title line without meta line raised to 48, the content in the middle (± 1 px), the circle there too
    for (const id of ['kh-kino', 'kh-brunch', 'kh-rezept']) {
      const f = await facts(page, id);
      expect(f.card.height, `${id}: Ruhehöhe`).toBeCloseTo(R1, 0);
      expect(Math.abs(f.content - (f.card.y + f.card.height / 2)), `${id}: Titel auf der Mitte`).toBeLessThanOrEqual(1);
      expect(Math.abs((f.circle ?? 0) - (f.card.y + f.card.height / 2)), `${id}: Kreis auf der Mitte`).toBeLessThanOrEqual(1);
    }
    // a card with a meta line is R1 tall by itself: as before, title at the top
    for (const id of ['kh-konzert', 'kh-blut']) {
      const f = await facts(page, id);
      expect(f.card.height, `${id}: eigene Höhe`).toBeCloseTo(R1, 0);
      expect(f.titleTop, `${id}: Titel oben wie vorher`).toBeCloseTo(m.cardPaddingVertical, 0);
    }
    // taller than R1: its own height
    const steuer = await facts(page, 'kh-steuer');
    expect(steuer.card.height).toBeGreaterThan(R1);
    expect(steuer.titleTop).toBeCloseTo(m.cardPaddingVertical, 0);
    // a cell with frames (the frames and its „Allgemein“): the heights and the title's place of before (± 0 px)
    for (const id of ['kh-hanteln', 'kh-dehnen', 'kh-band']) {
      const f = await facts(page, id);
      expect(f.card.height, `${id}: im Fach wie vorher`).toBeCloseTo(cardHeight(1, false, 'compact'), 0);
      expect(f.titleTop, `${id}: Titel wie vorher`).toBeCloseTo(m.cardPaddingVertical, 0);
      expect(Math.abs((f.circle ?? 0) - (f.card.y + f.card.height / 2)), `${id}: Kreis auf der Mitte`).toBeLessThanOrEqual(1);
    }
    // r1 of KH1-E4: the cards without extra rows with one or two title lines in plain cells stand in at most two heights
    const plain = await allBoxes(page);
    const heights = new Set(['kh-kino', 'kh-brunch', 'kh-rezept', 'kh-konzert', 'kh-blut'].map((id) => Math.round(plain[id].height)));
    expect(heights.size).toBeLessThanOrEqual(2);
  });

  test('Ziehen mit der Maus: aus einer Zelle mit Fächern in eine ohne und zurück – Geist, Lücke und Landeplatz, beim Loslassen bewegt sich nichts', async ({ page }) => {
    await scene(page);
    await boardAnchor(page, W41, 300);
    const placeOf = async () => (await allBoxes(page))['kh-kino'];
    // 1. a raised card (Kino, 48 shown, 32 own) into the frame „Kraft“
    const kino = await boxOf(card(page, 'kh-kino'));
    expect(kino.height).toBeCloseTo(R1, 0);
    await mouseLift(page, await grab(page, 'kh-kino'), await frameCentre(page, 'kh-kraft'));
    const g1 = await ghostBox(page);
    expect(Math.abs(g1.height - kino.height), 'Geist so hoch wie das gezeigte Kasterl, auch über dem Fach').toBeLessThanOrEqual(1);
    // the landing place (the dashed card) in the frame: the card's own height there
    const place1 = await placeOf();
    expect(place1.x, 'Landeplatz in „Sport“').toBeGreaterThan(kino.x + kino.width);
    expect(place1.height, 'Landeplatz im Fach: die eigene Höhe').toBeCloseTo(cardHeight(1, false, 'compact'), 0);
    const before1 = await allBoxes(page, 'kh-kino');
    await page.mouse.up();
    await page.waitForTimeout(900);
    expectUnmoved(before1, await allBoxes(page, 'kh-kino'), 'Loslassen im Fach');
    const landed1 = await placeOf();
    expect(Math.abs(landed1.y - place1.y) + Math.abs(landed1.height - place1.height), 'gelandet, wo der Landeplatz stand').toBeLessThanOrEqual(1);
    // 2. back into the plain cell of „Medizin“: lifted at its own height, the landing place raised again
    const medizin = await boxOf(card(page, 'kh-rezept'));
    await mouseLift(page, await grab(page, 'kh-kino'), { x: medizin.x + medizin.width / 2, y: medizin.y + medizin.height + 30 });
    const g2 = await ghostBox(page);
    expect(Math.abs(g2.height - landed1.height), 'Geist beim Heben aus dem Fach: seine Höhe dort').toBeLessThanOrEqual(1);
    const place2 = await placeOf();
    expect(place2.x, 'Landeplatz in „Medizin“').toBeGreaterThanOrEqual(medizin.x - 1);
    expect(place2.height, 'Landeplatz ohne Fächer: Ruhehöhe').toBeCloseTo(R1, 0);
    const before2 = await allBoxes(page, 'kh-kino');
    await page.mouse.up();
    await page.waitForTimeout(900);
    expectUnmoved(before2, await allBoxes(page, 'kh-kino'), 'Loslassen ohne Fächer');
    expect((await boxOf(card(page, 'kh-kino'))).height).toBeCloseTo(R1, 0);
  });

  test('Tastatur-Heben: von einer Zelle ohne Fächer in eine mit und weiter – die Höhe folgt der Zelle, beim Ablegen bewegt sich nichts', async ({ page }) => {
    await scene(page);
    await boardAnchor(page, W41, 300);
    const c = card(page, 'kh-kino');
    await c.focus();
    await page.keyboard.press('Space');
    await expect(c).toHaveAttribute('aria-label', /, gehoben$/);
    expect((await boxOf(c)).height, 'gehoben am Platz: die Ruhehöhe').toBeCloseTo(R1, 0);
    // → „Sport“ (a cell with frames): its own height
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    await expect.poll(async () => (await boxOf(card(page, 'kh-kino'))).height).toBeCloseTo(cardHeight(1, false, 'compact'), 0);
    // → „Medizin“ (plain): raised again
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(500);
    await expect.poll(async () => (await boxOf(card(page, 'kh-kino'))).height).toBeCloseTo(R1, 0);
    const before = await allBoxes(page);
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    expectUnmoved(before, await allBoxes(page), 'Ablegen per Tastatur');
  });
});

type Counts = Record<string, number>;
const windowStart = (page: Page, label: string) => page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label);
const windowStop = (page: Page) => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

test.describe('kasterl-hoehe · Render-Probe beim Ziehen', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  test('ein angehobenes Kasterl über Zellen mit und ohne Fächer gezogen: kein React-Render je Drag-Frame; der Drop rendert (Gegenfall)', async ({ page }) => {
    await scene(page, { query: '?hud=1' });
    await boardAnchor(page, W41, 300);
    await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
    const from = await grab(page, 'kh-kino');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(from.x + i * 3, from.y + i * 3);
      await page.waitForTimeout(16);
    }
    await expect(page.locator('[data-dragghost]')).toHaveCount(1);
    await page.waitForTimeout(300);
    expect(await windowStart(page, 'drag')).toBe(true);
    // across „Sport“ (frames, „Allgemein“) to „Medizin“ (plain) and back: many target changes
    const kraft = await frameCentre(page, 'kh-kraft');
    const ausd = await frameCentre(page, 'kh-ausd');
    const med = await boxOf(card(page, 'kh-blut'));
    const way: Point[] = [kraft, ausd, { x: ausd.x, y: ausd.y + 60 }, { x: med.x + med.width / 2, y: med.y + med.height / 2 }, kraft];
    let at = { x: from.x + 18, y: from.y + 18 };
    for (const p of way) {
      for (let i = 1; i <= 12; i++) {
        await page.mouse.move(at.x + ((p.x - at.x) * i) / 12, at.y + ((p.y - at.y) * i) / 12);
        await page.waitForTimeout(16);
      }
      at = p;
    }
    await page.waitForTimeout(200);
    const drag = await windowStop(page);
    test.info().annotations.push({ type: 'renders-drag', description: JSON.stringify(drag) });
    for (const name of ['Card', 'WeekRow', 'Board', 'RoutineRows']) expect(drag[name] ?? 0, `${name} beim Ziehen`).toBe(0);
    // counter case: the drop commits and renders the board
    expect(await windowStart(page, 'drop')).toBe(true);
    await page.mouse.up();
    await page.waitForTimeout(900);
    const drop = await windowStop(page);
    test.info().annotations.push({ type: 'renders-drop', description: JSON.stringify(drop) });
    expect((drop.Card ?? 0) + (drop.WeekRow ?? 0) + (drop.Board ?? 0), 'der Drop rendert').toBeGreaterThan(0);
  });
});

test.describe('kasterl-hoehe · 1024 Maus: großes Layout', { tag: ['@tablet', '@board'] }, () => {
  test('bei 1024 px mit der Maus gilt die Ruhehöhe (KH1-E2), im Fach nicht', async ({ page }) => {
    await scene(page);
    expect((await facts(page, 'kh-kino')).card.height).toBeCloseTo(R1, 0);
    expect((await facts(page, 'kh-band')).card.height).toBeCloseTo(cardHeight(1, false, 'compact'), 0);
  });
});

test.describe('kasterl-hoehe · kleine Layouts ± 0 px', { tag: ['@desktop', '@board'] }, () => {
  test('900 px mit der Maus: Dichte „komfortabel“, keine Ruhehöhe – Höhen und Titel wie vorher', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await scene(page);
    const m = DENSITY.comfortable;
    for (const id of ['kh-kino', 'kh-band', 'kh-konzert']) {
      const f = await facts(page, id);
      const meta = id === 'kh-konzert';
      expect(f.card.height, id).toBeCloseTo(cardHeight(1, meta, 'comfortable'), 0);
      expect(f.titleTop, `${id}: Titel oben`).toBeCloseTo(m.cardPaddingVertical, 0);
    }
  });
});

test.describe('kasterl-hoehe · iPad: keine Ruhehöhe', { tag: ['@ipad', '@board'] }, () => {
  for (const [w, h] of [
    [820, 1180],
    [1180, 820],
  ] as const) {
    test(`${w} px Touch: Höhen und Lage des Titels wie vorher (± 0 px)`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await scene(page);
      const m = DENSITY.comfortable;
      for (const id of ['kh-kino', 'kh-rezept', 'kh-band', 'kh-konzert']) {
        const f = await facts(page, id);
        expect(f.card.height, id).toBeCloseTo(cardHeight(1, id === 'kh-konzert', 'comfortable'), 0);
        expect(f.titleTop, `${id}: Titel oben`).toBeCloseTo(m.cardPaddingVertical, 0);
      }
    });
  }

  test('Touch mit gewählter Dichte „kompakt“: kleine Höhen, keine Ruhehöhe (KH1-E2)', async ({ page }) => {
    await scene(page);
    await gotoReady(page, '/settings');
    await page.getByLabel('Dichte: Kompakt').click();
    await gotoReady(page, '/');
    for (const id of ['kh-kino', 'kh-rezept', 'kh-band']) {
      const f = await facts(page, id);
      expect(f.card.height, id).toBeCloseTo(cardHeight(1, false, 'compact'), 0);
      expect(f.titleTop, `${id}: Titel oben`).toBeCloseTo(DENSITY.compact.cardPaddingVertical, 0);
    }
  });

  test('Ziehen am iPad: Geist beim Heben so hoch wie das Kasterl, Landeplatz in der Höhe nach dem Drop, beim Loslassen bewegt sich nichts', async ({ page }) => {
    await scene(page);
    await boardAnchor(page, W41, 300);
    const from = await grab(page, 'kh-kino');
    const to = await frameCentre(page, 'kh-kraft');
    const before = await boxOf(card(page, 'kh-kino'));
    const cdp: CDPSession = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p: Point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }] });
    try {
      await touch('touchStart', from);
      await page.waitForTimeout(450);
      for (let i = 1; i <= 24; i++) {
        await touch('touchMove', { x: from.x + ((to.x - from.x) * i) / 24, y: from.y + ((to.y - from.y) * i) / 24 });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(350);
      const g = await ghostBox(page);
      expect(Math.abs(g.height - before.height), 'Geist so hoch wie das Kasterl').toBeLessThanOrEqual(1);
      expect((await boxOf(card(page, 'kh-kino'))).height, 'Landeplatz im Fach').toBeCloseTo(cardHeight(1, false, 'comfortable'), 0);
      const held = await allBoxes(page, 'kh-kino');
      await touch('touchEnd', to);
      await page.waitForTimeout(900);
      expectUnmoved(held, await allBoxes(page, 'kh-kino'), 'Loslassen am iPad');
      // R13-KH1-B4: and back – from the frame into the plain cell of „Medizin“ (before only one way)
      const inFrame = await boxOf(card(page, 'kh-kino'));
      const back = await grab(page, 'kh-kino');
      const medizin = await boxOf(card(page, 'kh-rezept'));
      const to2 = { x: medizin.x + medizin.width / 2, y: medizin.y + medizin.height + 30 };
      await touch('touchStart', back);
      await page.waitForTimeout(450);
      for (let i = 1; i <= 24; i++) {
        await touch('touchMove', { x: back.x + ((to2.x - back.x) * i) / 24, y: back.y + ((to2.y - back.y) * i) / 24 });
        await page.waitForTimeout(16);
      }
      await page.waitForTimeout(350);
      const g2 = await ghostBox(page);
      expect(Math.abs(g2.height - inFrame.height), 'Geist beim Heben aus dem Fach: seine Höhe dort').toBeLessThanOrEqual(1);
      const place2 = (await allBoxes(page))['kh-kino'];
      expect(place2.x, 'Landeplatz in „Medizin“').toBeGreaterThanOrEqual(medizin.x - 1);
      expect(place2.height, 'Landeplatz ohne Fächer: keine Ruhehöhe am iPad').toBeCloseTo(cardHeight(1, false, 'comfortable'), 0);
      const held2 = await allBoxes(page, 'kh-kino');
      await touch('touchEnd', to2);
      await page.waitForTimeout(900);
      expectUnmoved(held2, await allBoxes(page, 'kh-kino'), 'Loslassen am iPad (zurück)');
    } finally {
      await cdp.detach();
    }
  });
});

test.describe('kasterl-hoehe · Handy 390: keine Ruhehöhe', { tag: ['@mobile', '@handy'] }, () => {
  test('die Kasterl der Seite messen sich selbst: Titel oben, Höhe ab 44 px wie vorher', async ({ page }) => {
    await scene(page);
    const cards = await page.locator(`${SCENE} [data-mpage="${W41}"] [role="button"][aria-label^="Kino,"]`).first();
    const b = await boxOf(cards);
    expect(b.height).toBeCloseTo(44, 0);
    const title = await boxOf(cards.locator('[data-cardtitle]'));
    expect(title.y - b.y, 'Titel oben').toBeCloseTo(DENSITY.comfortable.cardPaddingVertical, 0);
  });
});

/**
 * The matrix (requirement 5): every card of the board in view – nothing cut (title, meta line), nothing covered (title, meta line,
 * `Repeat`, circle, grip dots), and each card as tall as its rule (own height from lines, meta line and extra rows; in a large
 * layout's plain cell at least R1). Returns the number of cards checked.
 */
async function expectRobust(page: Page, o: { density: Density; rest: number; phone?: boolean }): Promise<number> {
  const found = await page.evaluate(
    ({ scene, phone }) => {
      const R = (r: DOMRect) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height });
      // drawn text only: the screen readers' text of flame and goal (1 px, opacity 0) is no text on the card
      const drawn = (e: Element) => {
        if (e.getBoundingClientRect().width <= 1) return false;
        for (let a: Element | null = e; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).opacity === '0') return false;
        return true;
      };
      const textRects = (e: Element) => {
        if (!drawn(e)) return [];
        const range = document.createRange();
        range.selectNodeContents(e);
        return [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5).map(R);
      };
      const els = phone ? [...document.querySelectorAll(`${scene} [data-mpage] [role="button"][aria-label]`)].filter((e) => e.querySelector('[data-cardtitle]')) : [...document.querySelectorAll(`${scene} [data-itemid][data-inline="1"]`)];
      const out = [];
      for (const el of els) {
        const c = el.getBoundingClientRect();
        if (c.width === 0 || c.bottom < 0 || c.top > innerHeight) continue;
        const wrap = el.closest('[style*="translate"]') ?? el.parentElement!;
        const title = el.querySelector('[data-cardtitle]') as HTMLElement | null;
        if (!title) continue;
        const lh = parseFloat(getComputedStyle(title).lineHeight) || 18;
        const tr = title.getBoundingClientRect();
        // the card view's body: the title, then the lines after it (note line, meta line; a routine's empty room left out)
        const root = el.hasAttribute('data-itemid') ? el.firstElementChild! : el;
        const body = [...root.children].find((ch) => ch.contains(title))!;
        const kids = [...body.children];
        const at = kids.findIndex((k) => k.contains(title));
        const after = kids.slice(at + 1).filter((k) => k.getBoundingClientRect().height > 0 && (k.children.length > 0 || (k.textContent ?? '') !== ''));
        const note = after.find((k) => k.hasAttribute('data-cardnote') || k.querySelector('[data-cardnote]')) ?? null;
        const meta = after.filter((k) => k !== note);
        const rows = wrap.querySelector('[data-routinerows]');
        const today = wrap.querySelector('[data-routinetoday]');
        const repeat = el.querySelector('[data-routinesigns]');
        const circle = wrap.querySelector('[data-checkfor] > div') ?? wrap.querySelector('[data-routinecheck] > div') ?? wrap.querySelector('[data-eventmark]');
        // a cell with compartment frames (its „Allgemein“ included): the frames of the row over the card's middle
        const cx = c.left + c.width / 2;
        const framed = [...(el.closest('[data-boardweek]')?.querySelectorAll('[data-slotframe]') ?? [])].some((fr) => {
          const r = fr.getBoundingClientRect();
          return r.left <= cx && cx <= r.right;
        });
        out.push({
          framed,
          id: el.getAttribute('data-itemid') ?? el.getAttribute('aria-label') ?? '',
          card: R(c),
          lines: Math.max(1, Math.round(tr.height / lh)),
          titleCut: title.scrollHeight - title.clientHeight > 1 || tr.bottom > c.bottom + 0.5 || tr.right > c.right + 0.5,
          titleText: textRects(title),
          // the drawn text only: a part wrapped into a line's hidden second line lies below the line's box
          metaText: [...meta, ...(note ? [note] : [])].flatMap((m) => {
            const box = m.getBoundingClientRect();
            return [...m.querySelectorAll('*'), m]
              .filter((x) => x.children.length === 0 && (x.textContent ?? '').trim() !== '')
              .flatMap((x) => textRects(x))
              .filter((r) => r.t < box.bottom - 0.5 && r.l < box.right - 0.5);
          }),
          metaBoxes: meta.map((m) => R(m.getBoundingClientRect())),
          rows: today ? 2 : rows ? 1 : 0,
          note: !!note,
          repeat: repeat ? R(repeat.getBoundingClientRect()) : null,
          circle: circle ? R(circle.getBoundingClientRect()) : null,
        });
      }
      return out;
    },
    { scene: SCENE, phone: !!o.phone },
  );
  const overlap = (a: { l: number; t: number; r: number; b: number }, b: { l: number; t: number; r: number; b: number }) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  for (const f of found) {
    expect(f.titleCut, `${f.id}: Titel nicht abgeschnitten`).toBe(false);
    for (const m of f.metaBoxes) expect(m.b, `${f.id}: Meta-Zeile im Kasterl`).toBeLessThanOrEqual(f.card.b + 0.5);
    const texts = [...f.titleText, ...f.metaText];
    for (const t of texts) {
      if (f.repeat) expect(overlap(f.repeat, t), `${f.id}: Repeat überdeckt keinen Text`).toBe(false);
      if (f.circle) expect(overlap(f.circle, t), `${f.id}: Kreis überdeckt keinen Text`).toBe(false);
    }
    if (f.repeat && f.circle) expect(overlap(f.repeat, f.circle), `${f.id}: Repeat neben dem Kreis`).toBe(false);
    if (!o.phone) {
      const extra = (f.rows ? routineExtraHeight(f.rows as 1 | 2, o.density) : 0) + (f.note ? cardNoteLineHeight(o.density) : 0);
      const want = ruleHeight({ lines: f.lines, meta: f.metaBoxes.length > 0, extra, density: o.density, rest: f.framed ? 0 : o.rest });
      expect(Math.abs(f.card.h - want), `${f.id}: so hoch wie sein Platz (${f.card.h} vs ${want})`).toBeLessThanOrEqual(1);
    }
  }
  return found.length;
}

/** Nothing moves after the first paint: the boxes now and 1.2 s later (± 0.5 px). */
async function expectStill(page: Page): Promise<void> {
  const a = await allBoxes(page);
  await page.waitForTimeout(1200);
  const b = await allBoxes(page);
  for (const [id, r] of Object.entries(a)) if (b[id]) expect(Math.abs(b[id].y - r.y) + Math.abs(b[id].height - r.height), `${id} ruht`).toBeLessThanOrEqual(0.5);
}

test.describe('kasterl-hoehe · Matrix Maus (Anf. 5)', { tag: ['@desktop', '@board', '@faecher'] }, () => {
  for (const [w, h, panel] of [
    [1440, 900, false],
    [1440, 900, true],
    [900, 900, false],
  ] as const) {
    test(`${w} px${panel ? ' mit Details-Leiste' : ''}: nichts abgeschnitten, nichts überdeckt, jedes Kasterl so hoch wie sein Platz, nichts bewegt sich`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      const compact = w >= 1024;
      await scene(page, { matrix: true, kinds: compact });
      if (panel) {
        await card(page, 'kh-brunch').click();
        await expect(page.locator('[data-panel="details"]').filter({ visible: true }).first()).toBeVisible();
        await page.waitForTimeout(700);
      }
      await expectStill(page);
      expect(await expectRobust(page, { density: compact ? 'compact' : 'comfortable', rest: compact ? R1 : 0 })).toBeGreaterThan(8);
      // R13-KH1-B4: the cells of a project's stages and of „Heute“ have frames – a card without meta line keeps its own height there
      if (compact) for (const id of ['kh-plan', 'kh-tun', 'kh-ohne']) expect((await boxOf(card(page, id))).height, `${id}: im Fach seine eigene Höhe`).toBeCloseTo(cardHeight(1, false, 'compact'), 0);
    });
  }

  test('1440 mit Kurznotiz-Zeile: die Zeile am Fuß, der Titel oben – nichts überdeckt', async ({ page }) => {
    await page.addInitScript(() => ((globalThis as unknown as Record<string, unknown>).__APP_CARD_NOTES__ = true));
    await scene(page, { matrix: true });
    await expect(card(page, 'kh-notiz').locator('[data-cardnote]')).toHaveCount(1);
    expect(await expectRobust(page, { density: 'compact', rest: R1 })).toBeGreaterThan(8);
  });
});

test.describe('kasterl-hoehe · Matrix 1024 Maus (Anf. 5)', { tag: ['@tablet', '@board'] }, () => {
  test('1024 px: nichts abgeschnitten, nichts überdeckt, jedes Kasterl so hoch wie sein Platz', async ({ page }) => {
    await scene(page, { matrix: true, kinds: true });
    await expectStill(page);
    expect(await expectRobust(page, { density: 'compact', rest: R1 })).toBeGreaterThan(8);
    // R13-KH1-B4: stages and „Heute“ – their frames keep the cards' own height
    for (const id of ['kh-plan', 'kh-tun', 'kh-ohne']) expect((await boxOf(card(page, id))).height, `${id}: im Fach seine eigene Höhe`).toBeCloseTo(cardHeight(1, false, 'compact'), 0);
  });
});

test.describe('kasterl-hoehe · Matrix iPad (Anf. 5)', { tag: ['@ipad', '@board'] }, () => {
  for (const [w, h] of [
    [820, 1180],
    [1180, 820],
  ] as const) {
    test(`${w} px Touch: nichts abgeschnitten, nichts überdeckt, jedes Kasterl so hoch wie sein Platz`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await scene(page, { matrix: true });
      await expectStill(page);
      expect(await expectRobust(page, { density: 'comfortable', rest: 0 })).toBeGreaterThan(8);
    });
  }
});

test.describe('kasterl-hoehe · Matrix Handy (Anf. 5)', { tag: ['@mobile', '@handy'] }, () => {
  test('390 px: nichts abgeschnitten, nichts überdeckt', async ({ page }) => {
    await scene(page, { matrix: true });
    expect(await expectRobust(page, { density: 'comfortable', rest: 0, phone: true })).toBeGreaterThan(3);
  });
});
