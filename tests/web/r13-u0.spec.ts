// Paket r13-u0 – „+ Element“ dezent (Robin N065, U-E5; Auftrag runde13-oberflaeche, Paket U0, Anforderung 6). Geprüft im Browser:
// desktop (Maus): in Ruhe hat jedes Feld die Deckkraft 0 (Playwright hält Deckkraft 0 für sichtbar – darum wird sie gelesen),
// beim Zeigen auf die Zelle (auch über ihre Kasterl) 1 mit einem Schritt ≤ 300 ms, beim Verlassen wieder 0; Platz und Größe des
// Felds bleiben; ein Klick legt genau ein Element an; der Tab-Fokus zeigt das Feld; beim Ziehen zeigt nur die Zielzelle ihre
// Löschzone und kein Feld „+ Element“; das Mausrad schiebt Zellen unter dem ruhenden Zeiger durch und das Feld folgt; die Maus über
// 20 Zellen rendert weder AddField noch CellBackground (Gegenfall: eine neue Fensterbreite rendert sie).
// ipad (Touch 820): in Ruhe unsichtbar, das schwebende „+“ unten rechts; ein Tipp auf eine Zelle zeigt ihr Feld, ein Tipp aufs
// Feld legt genau eines an; ein Tipp auf ein unsichtbares Feld zeigt es nur; ein Tipp anderswo und Scrollen blenden aus; das „+“
// legt in der aktuellen Woche (Spaltenwahl) bzw. in der Zelle des gewählten Kasterls an; der Doppeltipp legt an; die letzte Zeile
// lässt sich frei über das „+“ scrollen. mobile: das „+“ des Handys bleibt.
// Seit r13-g11 (Robin V410) trägt das Feld zwei Knöpfe, „+ Aufgabe“ und „+ Termin“ (eigene Spec r13-g11); hier gilt das Feld als
// Ganzes, der Name ist der des ersten Knopfs, und Tab wandert über beide.
// Seit r13-g12 (Robin V410, G12-E6) ist das schwebende „+“ das „Aufgabe anlegen“ eines Paars mit „Termin anlegen“ (eigene Spec
// r13-g12); seine Chips heißen „Aufgabe in <Spalte> anlegen“.

import type { Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { expect, gotoReady, installRenderCounter, readRenderCount, startRenderCount, test, touchDrag } from './fixtures';
import { boardPanelRight } from './leisteSeite';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const W42 = '2026-W42';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const mid = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The keys (`<week>/<column id>`) of a week's cells, in column order. */
async function cellKeys(page: Page, week: string): Promise<string[]> {
  return page.evaluate(
    ({ scene, week: w }) =>
      [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek="${w}"] [data-boardcell][data-addcell]`)]
        .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
        .map((e) => e.getAttribute('data-addcell') ?? ''),
    { scene: SCENE, week },
  );
}

/**
 * A field's face („+ Element“, in the delete zone's previous sibling; r14-gf5: the face itself fades, its button stays at full
 * opacity): its opacity, transition duration and the field's place.
 */
async function face(page: Page, key: string): Promise<{ opacity: number; duration: number; box: Box; label: string }> {
  return page.evaluate(
    ({ scene, key: k }) => {
      const zone = document.querySelector(`${scene} [data-deletezone="${k}"]`) as HTMLElement | null;
      const rest = zone?.previousElementSibling?.querySelector<HTMLElement>('[data-addface]') ?? null;
      const place = document.querySelector(`${scene} [data-addcell="${k}"]:not([data-boardcell])`) as HTMLElement | null;
      if (!rest || !place) return { opacity: -1, duration: -1, box: { x: 0, y: 0, w: 0, h: 0 }, label: '' };
      const cs = getComputedStyle(rest);
      const r = place.getBoundingClientRect();
      return { opacity: Number(cs.opacity), duration: parseFloat(cs.transitionDuration) * 1000, box: { x: r.left, y: r.top, w: r.width, h: r.height }, label: place.querySelector('[role="button"]')?.getAttribute('aria-label') ?? '' };
    },
    { scene: SCENE, key },
  );
}

/** Keys of the fields whose face shows (opacity > 0.5) among the mounted ones. */
async function shownFaces(page: Page): Promise<string[]> {
  return page.evaluate(
    (scene) =>
      [...document.querySelectorAll<HTMLElement>(`${scene} [data-deletezone]`)]
        .filter((z) => Number(getComputedStyle(z.previousElementSibling?.querySelector('[data-addface]') as HTMLElement).opacity) > 0.5)
        .map((z) => z.getAttribute('data-deletezone') ?? ''),
    SCENE,
  );
}

/** Keys of the delete zones that show (opacity > 0.5). */
async function shownZones(page: Page): Promise<string[]> {
  return page.locator(`${SCENE} [data-deletezone]`).evaluateAll((els) => els.filter((e) => Number(getComputedStyle(e).opacity) > 0.5).map((e) => e.getAttribute('data-deletezone') ?? ''));
}

/** The cell background's box. */
async function cellBox(page: Page, key: string): Promise<Box> {
  return page.evaluate(
    ({ scene, key: k }) => {
      const r = (document.querySelector(`${scene} [data-boardcell][data-addcell="${k}"]`) as HTMLElement).getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    },
    { scene: SCENE, key },
  );
}

/** Cards standing in a cell (their centre inside the cell's box), with their boxes. */
async function cardsIn(page: Page, key: string): Promise<{ id: string; box: Box }[]> {
  return page.evaluate(
    ({ scene, key: k }) => {
      const cell = (document.querySelector(`${scene} [data-boardcell][data-addcell="${k}"]`) as HTMLElement).getBoundingClientRect();
      const row = document.querySelector(`${scene} [data-boardweek="${k.split('/')[0]}"]`) as HTMLElement;
      const out: { id: string; box: { x: number; y: number; w: number; h: number } }[] = [];
      const seen = new Set<string>();
      for (const el of row.querySelectorAll<HTMLElement>('[data-itemid]')) {
        const id = el.getAttribute('data-itemid') ?? '';
        if (seen.has(id)) continue;
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        if (r.width < 20 || cx < cell.left || cx > cell.right || cy < cell.top || cy > cell.bottom) continue;
        seen.add(id);
        out.push({ id, box: { x: r.left, y: r.top, w: r.width, h: r.height } });
      }
      return out;
    },
    { scene: SCENE, key },
  );
}

/**
 * A point on the cell's own free surface (not on a card or the field), in view below the heads: the middle of the longest free
 * stretch in the cell's middle – well away from cards and edges (Chrome's touch emulation moves a tap close to a button onto it).
 */
async function freePoint(page: Page, key: string): Promise<{ x: number; y: number }> {
  const p = await page.evaluate(
    ({ scene, key: k }) => {
      const cell = document.querySelector(`${scene} [data-boardcell][data-addcell="${k}"]`) as HTMLElement;
      const r = cell.getBoundingClientRect();
      const top = Math.max(r.top, 150);
      const bottom = Math.min(r.bottom, innerHeight - 10);
      let best: { x: number; y: number; len: number } | null = null;
      for (const fx of [0.5, 0.3, 0.7]) {
        const x = r.left + r.width * fx;
        let start = -1;
        for (let y = top + 2; y <= bottom; y += 2) {
          const free = y < bottom && document.elementFromPoint(x, y) === cell;
          if (free && start < 0) start = y;
          if (!free && start >= 0) {
            const len = y - start;
            if (!best || len > best.len) best = { x, y: start + len / 2, len };
            start = -1;
          }
        }
      }
      return best && best.len >= 10 ? { x: best.x, y: best.y } : null;
    },
    { scene: SCENE, key },
  );
  if (!p) throw new Error(`no free point in ${key}`);
  return p;
}

/** A point in the cell for the mouse: its free surface, else the middle of a card in view (a card counts as its cell). */
async function pointIn(page: Page, key: string): Promise<{ x: number; y: number }> {
  try {
    return await freePoint(page, key);
  } catch {
    const card = (await cardsIn(page, key)).find((c) => c.box.y > 150 && c.box.y + c.box.h < (page.viewportSize()?.height ?? 900) - 10);
    if (!card) throw new Error(`no point in ${key}`);
    return mid(card.box);
  }
}

/** The first of the keys whose cell has free surface in view, with that point. */
async function freeCell(page: Page, keys: string[]): Promise<{ key: string; at: { x: number; y: number } }> {
  for (const key of keys) {
    try {
      return { key, at: await freePoint(page, key) };
    } catch {
      // full in view: the next one
    }
  }
  throw new Error(`no free surface in ${keys.join(', ')}`);
}

/** Waits until the face of `key` has reached `opacity` (the end of its CSS step). */
async function faceSettles(page: Page, key: string, opacity: number): Promise<void> {
  await expect.poll(async () => (await face(page, key)).opacity, `${key}: face ${opacity}`).toBe(opacity);
}

test.describe('r13-u0 Maus: „+ Element“ nur beim Zeigen', { tag: ['@desktop', '@board'] }, () => {
  test('in Ruhe Deckkraft 0; Zeigen auf die Zelle (auch über ein Kasterl) blendet in ≤ 300 ms ein, Verlassen aus; Platz und Größe bleiben; ein Klick legt genau eines an', async ({ page }) => {
    await gotoReady(page, '/');
    // the pointer away from the board: every mounted field rests invisible
    await page.mouse.move(5, 5);
    await page.waitForTimeout(300);
    expect(await shownFaces(page), 'no face at rest').toEqual([]);
    const [a, b] = await cellKeys(page, W41);
    const restA = await face(page, a);
    expect(restA.opacity).toBe(0);
    // r13-g11 (Robin V410): the field holds „+ Aufgabe“ and „+ Termin“ – the first button's name
    // r14-al1 (R14-AL1-B3, L-78 with N283): with its column and week – „Aufgabe in Sport, KW 41 anlegen“
    expect(restA.label).toMatch(/^Aufgabe in .+, KW 41 anlegen$/);
    const cards = await cardsIn(page, a);
    expect(cards.length, 'a cell with cards').toBeGreaterThan(0);
    // over a card of the cell: its field shows – a step of about 90 ms (≤ 300 ms)
    await page.mouse.move(mid(cards[0].box).x, mid(cards[0].box).y, { steps: 4 });
    await faceSettles(page, a, 1);
    const shown = await face(page, a);
    expect(shown.duration, 'fade-in step').toBeLessThanOrEqual(300);
    expect(shown.duration, 'fade-in about 90 ms').toBe(90);
    expect(shown.box, 'place and size unchanged').toEqual(restA.box);
    expect(await shownFaces(page)).toEqual([a]);
    // the cell's own free surface keeps it; into the next cell: it goes (about 160 ms), the next one shows
    const freeA = await freePoint(page, a);
    await page.mouse.move(freeA.x, freeA.y, { steps: 3 });
    await page.waitForTimeout(150);
    expect(await shownFaces(page)).toEqual([a]);
    // its free surface, else a card of it (a card counts as its cell, above): since r13-kh1 (rest height 48 at 1440) the tallest cell
    // of a row may have none – its cards and their 8-px gaps fill it down to its field
    const freeB = await pointIn(page, b);
    await page.mouse.move(freeB.x, freeB.y, { steps: 6 });
    await faceSettles(page, a, 0);
    expect((await face(page, a)).duration, 'fade-out about 160 ms').toBe(160);
    await faceSettles(page, b, 1);
    expect(await shownFaces(page)).toEqual([b]);
    // the KW column is no cell: nothing shows there
    const kw = await page.locator(`${SCENE} [data-boardweek="${W41}"]`).getByText('KW 41', { exact: true }).boundingBox();
    await page.mouse.move(kw!.x + 4, kw!.y + kw!.height / 2, { steps: 6 });
    await faceSettles(page, b, 0);
    expect(await shownFaces(page)).toEqual([]);
    // a click on the field creates exactly one item in its cell (the pointer on it shows it again)
    const before = (await cardsIn(page, a)).length;
    const field = (await face(page, a)).box;
    await page.mouse.click(mid(field).x, mid(field).y);
    await expect.poll(async () => (await cardsIn(page, a)).length, 'one more card').toBe(before + 1);
    await page.waitForTimeout(400);
    expect((await cardsIn(page, a)).length, 'exactly one').toBe(before + 1);
  });

  test('der Tab-Fokus zeigt das Feld, „+ Aufgabe“ und danach „+ Termin“ (r13-g11); weiter getabbt geht es', async ({ page }) => {
    await gotoReady(page, '/');
    await page.mouse.move(5, 5);
    let key = '';
    for (let i = 0; i < 120 && !key; i++) {
      await page.keyboard.press('Tab');
      key = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return el?.getAttribute('data-addkind') === 'task' ? (el.closest('[data-addcell]')?.getAttribute('data-addcell') ?? '') : '';
      });
    }
    expect(key, 'Tab reaches a field').not.toBe('');
    await faceSettles(page, key, 1);
    expect(await shownFaces(page)).toEqual([key]);
    // r13-g11: the next Tab stays in the field – „+ Termin“ – and it keeps showing; the one after leaves it and it goes again
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toMatch(/^Termin in .+, KW \d+ anlegen$/);
    await page.waitForTimeout(300);
    expect(await shownFaces(page)).toEqual([key]);
    await page.keyboard.press('Tab');
    await faceSettles(page, key, 0);
  });

  test('beim Ziehen zeigt nur die Zielzelle ihre Löschzone, kein Feld „+ Element“; nach dem Ablegen das Feld der Zelle unter dem Zeiger', async ({ page }) => {
    await gotoReady(page, '/');
    // a card well clear of the auto-scroll bands (the board must not move under the pointer), and the next cell of its row
    let a = '';
    let b = '';
    let card: Box | undefined;
    for (const week of [W41, W42]) {
      const keys = await cellKeys(page, week);
      for (let i = 0; i < keys.length - 1 && !card; i++) {
        const c = (await cardsIn(page, keys[i])).find((x) => mid(x.box).y > 280 && mid(x.box).y < 600);
        if (c) {
          card = c.box;
          a = keys[i];
          b = keys[i + 1];
        }
      }
      if (card) break;
    }
    expect(card, 'a card in the middle of the view').toBeTruthy();
    const from = { x: card!.x + card!.w * 0.25, y: card!.y + card!.h / 2 };
    await page.mouse.move(from.x, from.y, { steps: 3 });
    await faceSettles(page, a, 1);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) {
      await page.mouse.move(from.x + 3 * i, from.y + i);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(300);
    expect(await shownZones(page), 'the source cell armed').toEqual([a]);
    expect(await shownFaces(page), 'no „+ Element“ while dragging').toEqual([]);
    // into the other cell (its middle, clear of the auto-scroll bands): its zone, still no face anywhere
    const cb = await cellBox(page, b);
    const target = { x: cb.x + cb.w / 2, y: Math.min(from.y, cb.y + cb.h - 60) };
    let at = { x: from.x + 12, y: from.y + 4 };
    for (let i = 1; i <= 20; i++) {
      await page.mouse.move(at.x + ((target.x - at.x) * i) / 20, at.y + ((target.y - at.y) * i) / 20);
      await page.waitForTimeout(16);
    }
    at = target;
    await expect.poll(() => shownZones(page)).toEqual([b]);
    expect(await shownFaces(page)).toEqual([]);
    // released there (the card moves into that cell): no zone, the field of the cell under the pointer again – without a further move
    // (released at home instead, the release may count as a click on the card and open the details, which moves the board)
    await page.mouse.up();
    await expect.poll(() => shownZones(page)).toEqual([]);
    await expect.poll(() => shownFaces(page)).toEqual([b]);
  });

  test('Mausrad: die Zellen wandern unter dem ruhenden Zeiger, das Feld folgt der Zelle darunter', async ({ page }) => {
    await gotoReady(page, '/');
    const [a] = await cellKeys(page, W41);
    const p = await freePoint(page, a);
    await page.mouse.move(p.x, p.y, { steps: 3 });
    await faceSettles(page, a, 1);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(600);
    // the cell under the resting pointer now (its key from the DOM) shows its field, and only it
    const under = await page.evaluate(
      ({ x, y, scene }) => {
        for (const c of document.querySelectorAll<HTMLElement>(`${scene} [data-boardcell][data-addcell]`)) {
          const r = c.getBoundingClientRect();
          if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return c.getAttribute('data-addcell') ?? '';
        }
        return '';
      },
      { ...p, scene: SCENE },
    );
    expect(under, 'a cell under the pointer after the wheel').not.toBe('');
    expect(under).not.toBe(a);
    await expect.poll(() => shownFaces(page)).toEqual([under]);
  });

  test('Render-Probe: die Maus über 20 Zellen rendert weder AddField noch CellBackground; Gegenfall: eine neue Fensterbreite rendert sie', async ({ page }) => {
    const names = ['AddFieldImpl', 'CellBackgroundImpl', 'WeekRowImpl', 'Board'];
    await installRenderCounter(page, names);
    await gotoReady(page, '/');
    await page.mouse.move(5, 5);
    const keys = [...(await cellKeys(page, W41)), ...(await cellKeys(page, W42))];
    expect(keys.length).toBeGreaterThanOrEqual(8);
    const points: { x: number; y: number }[] = [];
    for (const k of keys) points.push(await pointIn(page, k));
    expect(await startRenderCount(page), 'tracked components mounted').toBeGreaterThan(10);
    // 20 cells: across both weeks and back over the first ones; each one shows its field on the way
    const path = [...points, ...points.slice(0, 20 - points.length)].slice(0, 20);
    const pathKeys = [...keys, ...keys.slice(0, 20 - keys.length)].slice(0, 20);
    for (const [i, q] of path.entries()) {
      await page.mouse.move(q.x, q.y, { steps: 5 });
      await expect.poll(() => shownFaces(page), `cell ${i + 1} shows its field`).toEqual([pathKeys[i]]);
    }
    const counts = await readRenderCount(page);
    expect(counts.AddFieldImpl, `renders ${JSON.stringify(counts)}`).toBe(0);
    expect(counts.CellBackgroundImpl, `renders ${JSON.stringify(counts)}`).toBe(0);
    // nothing above them either (the commits that remain are the hover states of the cards passed on the way – a card shows its grip on
    // hover, as before r13-u0)
    expect(counts.WeekRowImpl, `renders ${JSON.stringify(counts)}`).toBe(0);
    expect(counts.Board, `renders ${JSON.stringify(counts)}`).toBe(0);
    // the counter case in the same run: a narrower window gives the columns new places – the fields and cells render
    await page.setViewportSize({ width: 1300, height: 900 });
    await expect.poll(async () => (await readRenderCount(page)).AddFieldImpl, 'a relayout renders the fields').toBeGreaterThan(0);
    expect((await readRenderCount(page)).CellBackgroundImpl).toBeGreaterThan(0);
  });
});

/** The board's floating „+“ (touch): since r14-al1 (E48) the one „+“ „Neu anlegen“ at the pair's „+“'s place (`data-createfab="task"`). */
const boardFab = (page: Page) => page.locator(`${SCENE} [data-createfab="task"] [role="button"][aria-label="Neu anlegen"]`);
/** r14-al1 (E48): the sheet „Neu“ of the „+“ – chip `column`, then `word` there. */
async function inSheet(page: Page, column: string, word = 'Aufgabe'): Promise<void> {
  const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
  await expect(sheet).toBeVisible();
  const chip = (await sheet.getByRole('button', { name: column, exact: true }).boundingBox())!;
  await page.touchscreen.tap(chip.x + chip.width / 2, chip.y + chip.height / 2);
  const b = (await sheet.getByRole('button', { name: new RegExp(`^${word} in ${column}, KW \\d+ anlegen$`) }).boundingBox())!;
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

test.describe('r13-u0 iPad (Touch 820): Tipp zeigt das Feld, das „+“ unten rechts', { tag: ['@ipad', '@board'] }, () => {
  // r13-kl1 (KL1-E6): these cases use the board’s details on the right as their setting (left: leiste-seite.spec.ts)
  test.beforeEach(async ({ page }) => {
    await boardPanelRight(page);
  });
  test('in Ruhe unsichtbar; ein Tipp auf die Zelle zeigt ihr Feld, ein Tipp darauf legt genau eines an; anderswo getippt geht es', async ({ page }) => {
    await gotoReady(page, '/');
    expect(await shownFaces(page), 'no face at rest').toEqual([]);
    const [a, b] = await cellKeys(page, W41);
    const restA = await face(page, a);
    expect(restA.box.h, 'the touch hit area').toBe(44);
    // a tap on the cell's free surface shows its field (place unchanged)
    const pa = await freePoint(page, a);
    await page.touchscreen.tap(pa.x, pa.y);
    await faceSettles(page, a, 1);
    expect(await shownFaces(page)).toEqual([a]);
    expect((await face(page, a)).box).toEqual(restA.box);
    // a tap on the shown field creates exactly one; r14-al1 (E47, L-78 mit N283 – until then „the field stays“): the chosen area goes
    // with it, the next tap chooses again
    const before = (await cardsIn(page, a)).length;
    const f = (await face(page, a)).box;
    await page.touchscreen.tap(mid(f).x, mid(f).y);
    await expect.poll(async () => (await cardsIn(page, a)).length, 'one more card').toBe(before + 1);
    await page.waitForTimeout(500);
    expect((await cardsIn(page, a)).length, 'exactly one').toBe(before + 1);
    await faceSettles(page, a, 0);
    // a tap on another cell: that one shows (the first stays hidden)
    const pb = await freePoint(page, b);
    await page.touchscreen.tap(pb.x, pb.y);
    await faceSettles(page, b, 1);
    await faceSettles(page, a, 0);
    // a tap on the KW column (no cell): none shows
    const kw = await page.locator(`${SCENE} [data-boardweek="${W41}"]`).getByText('KW 41', { exact: true }).boundingBox();
    await page.touchscreen.tap(kw!.x + 4, kw!.y + kw!.height / 2);
    await faceSettles(page, b, 0);
    expect(await shownFaces(page)).toEqual([]);
  });

  test('ein Tipp auf ein unsichtbares Feld zeigt es nur (legt nichts an); Scrollen blendet aus', async ({ page }) => {
    // r14-gf11 (iOS hit rule, fixtures.ts): the tap lands on the field's button at full opacity – only its face rests at 0 (r14-gf5,
    // N214-2: before, the row of both buttons rested at 0, which UIKit leaves out of the hit test)
    await gotoReady(page, '/');
    const [a] = await cellKeys(page, W41);
    const before = (await cardsIn(page, a)).length;
    const f = (await face(page, a)).box;
    await page.touchscreen.tap(mid(f).x, mid(f).y);
    await faceSettles(page, a, 1);
    await page.waitForTimeout(500);
    expect((await cardsIn(page, a)).length, 'nothing created').toBe(before);
    // a swipe up the board scrolls it – the field goes
    const p = await freePoint(page, a);
    await touchDrag(page, { x: p.x, y: p.y + 200 > 1000 ? p.y : p.y + 200 }, { x: p.x, y: p.y - 100 }, { steps: 12 });
    await faceSettles(page, a, 0);
    expect(await shownFaces(page)).toEqual([]);
  });

  // r14-al1 (E48, E40 (4); L-78 mit N214-12, N283): the „+“ opens the sheet „Neu“ (until then the column choice), the chosen card's
  // column offered; a double tap on free surface creates nothing any more. r14-et (Robin N310): the first tap on a card opens its
  // title, the „+“ beside it acts at once
  test('das „+“: ohne Auswahl über das Blatt „Neu“ in der aktuellen Woche, mit gewähltem Kasterl in dessen Zelle; Doppeltipp auf freie Fläche legt nichts an', async ({ page }) => {
    await gotoReady(page, '/');
    const fab = boardFab(page);
    await expect(fab).toHaveCount(1);
    const fb = (await fab.boundingBox())!;
    const vp = page.viewportSize()!;
    // bottom right in the board, a full touch target, the phone's size
    expect(fb.width).toBe(56);
    expect(fb.height).toBe(56);
    expect(fb.x + fb.width).toBeLessThanOrEqual(vp.width - 16);
    expect(fb.y + fb.height).toBeLessThanOrEqual(vp.height - 16);
    expect(fb.x).toBeGreaterThan(vp.width / 2);
    const keys = await cellKeys(page, W41);
    const sport = keys[2];
    const before = (await cardsIn(page, sport)).length;
    await page.touchscreen.tap(fb.x + fb.width / 2, fb.y + fb.height / 2);
    await page.waitForTimeout(350);
    await inSheet(page, 'Sport');
    await expect.poll(async () => (await cardsIn(page, sport)).length, 'created in the current week, column Sport').toBe(before + 1);
    // a card chosen in the next week: the „+“ creates in its cell, and the open details follow the new item
    await page.waitForTimeout(400);
    const [n0] = await cellKeys(page, W42);
    const first = (await cardsIn(page, n0))[0];
    expect(first, 'a card in KW 42').toBeTruthy();
    // since r13-u9 the week rows are taller: KW 42 can start below the screen – bring its first card into view
    await page.locator(`${SCENE} [data-boardweek="${W42}"] [data-itemid="${first.id}"]`).first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const target = (await cardsIn(page, n0)).find((c) => c.id === first.id)!;
    expect(target.box.y + target.box.h, 'the card in view').toBeLessThanOrEqual(vp.height);
    await page.touchscreen.tap(target.box.x + 20, target.box.y + target.box.h / 2);
    await expect(page).toHaveURL(new RegExp(`\\?item=${target.id}$`));
    // r14-sl1 (E19, L-78): the board's details stand beside it from 768 px, the narrow stage 384 px (überholt: the 320-px overlay)
    const sideOpen = page.locator(`${SCENE} [data-side="details"][data-sidestate="open"]`);
    await expect(sideOpen).toHaveCount(1);
    await page.waitForTimeout(400);
    // the panel glides in and the board orders itself anew once (r14-sl1): the „+“ moves with the board's edge – wait until it stands
    let lastFab = '';
    await expect
      .poll(async () => {
        const b = (await fab.boundingBox())!;
        const now = `${Math.round(b.x)},${Math.round(b.y)}`;
        const still = now === lastFab;
        lastFab = now;
        return still;
      }, { message: 'the „+“ stands', intervals: [150] })
      .toBe(true);
    const n0Before = (await cardsIn(page, n0)).length;
    // r13-g5 (G5-E5, Robin N083/V408): the details stand on the right – the „+“ stands beside them, shifted left
    const fbOpen = (await fab.boundingBox())!;
    expect(fbOpen.x + fbOpen.width, 'the „+“ beside the panel').toBeLessThanOrEqual(vp.width - 384);
    // Nacharbeit Los 1.0.2-B: the toast of the first creation (5 s) stood on the „+“ beside the panel and took this tap – the „+“ is
    // the top element at its centre, the toast stands above it
    expect(
      await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[aria-label="Neu anlegen"]'), [fbOpen.x + fbOpen.width / 2, fbOpen.y + fbOpen.height / 2]),
      'the „+“ free to tap beside the panel',
    ).toBe(true);
    await page.touchscreen.tap(fbOpen.x + fbOpen.width / 2, fbOpen.y + fbOpen.height / 2);
    // the sheet offers the chosen card's column; „Aufgabe“ creates in its cell
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await expect(sheet).toBeVisible();
    const add = (await sheet.getByRole('button', { name: /^Aufgabe in .+, KW 42 anlegen$/ }).boundingBox())!;
    await page.touchscreen.tap(add.x + add.width / 2, add.y + add.height / 2);
    await expect.poll(async () => (await cardsIn(page, n0)).length, 'created beside the chosen card').toBe(n0Before + 1);
    const toastBox = (await page.getByRole('alert').boundingBox())!;
    expect(toastBox.y + toastBox.height, 'the toast above the „+“ beside the panel').toBeLessThanOrEqual(fbOpen.y + 0.5);
    await expect(page).not.toHaveURL(new RegExp(`\\?item=${target.id}$`));
    await expect(sideOpen, 'the details stay open on the new item').toHaveCount(1);
    // r14-al1 (E40 (4), E47): a double tap on free surface creates nothing – it chooses the area
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    const inView = [...(await cellKeys(page, W42)), ...(await cellKeys(page, W41)), ...(await cellKeys(page, '2026-W43'))].reverse();
    const { key: a, at: p } = await freeCell(page, inView);
    const aBefore = (await cardsIn(page, a)).length;
    const cdp = await page.context().newCDPSession(page);
    for (let i = 0; i < 2; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      if (i === 0) await page.waitForTimeout(90);
    }
    await faceSettles(page, a, 1);
    await page.waitForTimeout(500);
    expect((await cardsIn(page, a)).length, 'the double tap creates nothing').toBe(aBefore);
    await cdp.detach();
  });

  // L-78 with E43 (SA-N3): since r14-hw the board grows by a block of weeks where the loaded ones end, and the rows in view keep their
  // place – until then it had an end, and the wheel stayed there. One jump to the end of the loaded weeks stops where the room below
  // the last row ends: that row lies free above the „+“, and the weeks after it come below
  test('Scroll-Reserve: am Ende der geladenen Wochen liegt die letzte Zeile frei über dem „+“; danach geht es weiter', async ({ page }) => {
    await gotoReady(page, '/');
    const fb = (await boardFab(page).boundingBox())!;
    // a turn of the wheel first (a user scroll: the start anchor lets go), then one jump to the end
    await page.mouse.move(500, 600);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(300);
    const read = () =>
      page.evaluate((scene) => {
        const rows = [...document.querySelectorAll<HTMLElement>(`${scene} [data-boardweek]`)].map((r) => ({ week: r.getAttribute('data-boardweek') ?? '', bottom: r.getBoundingClientRect().bottom }));
        let el: HTMLElement | null = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
        while (el && !(el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
        return { rows, scrollTop: el!.scrollTop, clientHeight: el!.clientHeight, scrollHeight: el!.scrollHeight, viewBottom: el!.getBoundingClientRect().bottom };
      }, SCENE);
    const start = await read();
    await page.evaluate((scene) => {
      let el: HTMLElement | null = document.querySelector<HTMLElement>(`${scene} [data-boardweek]`);
      while (el && !(el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      el!.scrollTop = el!.scrollHeight;
    }, SCENE);
    await expect.poll(async () => (await read()).scrollHeight, { message: 'the weeks after the loaded ones came', timeout: 5000 }).toBeGreaterThan(start.scrollHeight + 1000);
    await page.waitForTimeout(600);
    const end = await read();
    expect(Math.abs(end.scrollTop + end.clientHeight - start.scrollHeight), 'stopped at the end of the loaded weeks').toBeLessThanOrEqual(2);
    // 2027-W40: the last week the board loads at the start (52 weeks after KW 41; 2026 has 53 weeks)
    const last = end.rows.find((r) => r.week === '2027-W40');
    expect(last, 'the last loaded row stands in view').toBeDefined();
    expect(last!.bottom, 'the last loaded row ends above the „+“').toBeLessThanOrEqual(fb.y);
    expect(last!.bottom, 'and right above it – no bigger hole').toBeGreaterThan(fb.y - 60);
    expect(end.rows.map((r) => r.week), 'the next week below').toContain('2027-W41');
  });

  // Abnahme Los S: the close-on-hide of the choice lives in its own child (FabSceneCloser) – a switch must not render the board (fs5).
  // r14-al1 (E48): the sheet „Neu“ is modal – a switch of the view needs it closed first (Esc); after the return it stays closed
  test('Ansichtswechsel: das Board rendert dabei nicht; ein geschlossenes Blatt „Neu“ bleibt nach der Rückkehr zu', async ({ page }) => {
    await installRenderCounter(page, ['Board']);
    await gotoReady(page, '/');
    // the calendar once mounted (lazy), so the counted switch mounts nothing
    await switchView(page, 'Kalender');
    await expect(page.locator(`${SCENE} [data-calpage="current"]`).first()).toBeAttached();
    await switchView(page, 'Wochenboard');
    await expect(boardFab(page)).toHaveCount(1);
    await page.waitForTimeout(500);
    await startRenderCount(page);
    await switchView(page, 'Kalender');
    await expect(page.locator(`${SCENE} [data-calpage="current"]`).first()).toBeAttached();
    await switchView(page, 'Wochenboard');
    await expect(boardFab(page)).toHaveCount(1);
    await page.waitForTimeout(500);
    const switched = await readRenderCount(page);
    expect(switched.Board, `Board renders on the switch there and back (${JSON.stringify(switched)})`).toBe(0);
    // the sheet opened and closed, the view changed: back on the board nothing is open
    const fb = (await boardFab(page).boundingBox())!;
    await page.touchscreen.tap(fb.x + fb.width / 2, fb.y + fb.height / 2);
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await switchView(page, 'Kalender');
    await expect(page.locator(`${SCENE} [data-calpage="current"]`).first()).toBeAttached();
    await switchView(page, 'Wochenboard');
    await expect(boardFab(page), 'the „+“ is there').toHaveCount(1);
    await expect(sheet).toHaveCount(0);
  });
});

/** Switches the view by taps (r13-gk3: on the phone the switcher and its row, SPEZ §2.6). */
async function switchView(page: Page, label: 'Wochenboard' | 'Kalender'): Promise<void> {
  await ansicht(page, label);
}

test.describe('r13-u0 Handy 390: das „+“ bleibt', { tag: ['@mobile', '@handy'] }, () => {
  // r14-al1 (E48, E49): the one „+“ opens the sheet „Neu“ (until then the column choice with its X)
  test('ein „+“ für alle Spalten unten rechts, 56 px, abgerundetes Quadrat; das Blatt „Neu“ öffnet; kein Board-„+“', async ({ page }) => {
    await gotoReady(page, '/');
    const fab = page.locator('[data-createfab="task"] [role="button"][aria-label="Neu anlegen"]');
    const b = (await fab.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(b.width).toBe(56);
    expect(b.height).toBe(56);
    // r14-gf7 (Robin N215-6 „ganz unten in der Ecke“): 16 px from the right and the bottom edge (Material's margin), before 20
    expect(Math.round(vp.width - (b.x + b.width))).toBe(16);
    expect(Math.round(vp.height - (b.y + b.height))).toBe(16);
    // r14-fm1 (N309, V363): the big „+“ has the cards' corner, 8 (before 14)
    expect(await fab.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe('8px');
    expect(await fab.evaluate((el) => Number(getComputedStyle(el.parentElement as HTMLElement).opacity))).toBe(1);
    await expect(page.locator('[data-createfab="pair"]'), 'one pair for all columns, no second „+“').toHaveCount(1);
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.getByRole('button', { name: /^Aufgabe in .* anlegen$/ }).first()).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Neu', exact: true }).getByRole('button', { name: 'Schließen' })).toBeVisible();
  });
});
