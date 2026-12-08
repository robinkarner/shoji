// Fläche wählen, ein „+“ und das Blatt „Neu“ (Paket r14-al1, Auftrag runde14-1.0.2-teil-d, E40, E47 bis E50; Robin N283 „für was
// brauche ich da direkt ein Pop-up? Immer wenn ich es ausgewählt habe, habe ich eben Aufgaben und Termin angezeigt. Und ein weiterer
// Klick macht dann das, was es ist“, N214-12, N215-6, N215-8, N224 zu Frage 6). Geprüft im Browser:
// - desktop (Maus): ein Klick auf freie Fläche wählt sie – Ton, Ring innen in Akzent, die zwei gleich großen Knöpfe gerahmt, 28 px,
//   ohne dass die Zeile wächst; ein Klick auf „Aufgabe“ legt genau eins an und hebt die Wahl auf; Esc, ein Klick daneben und ein Klick
//   auf ein Element heben sie auf; ein Doppelklick auf freie Fläche legt nichts an; jede Zelle im Bild wird getroffen; ein Termin aus
//   dem Board hat Tag und Uhrzeit (E50).
// - ipad (Touch 820, dazu 1180 quer): der erste Tipp wählt, Knöpfe 44-px-Ziele und lesbar, der zweite legt an, ein schneller
//   Doppeltipp legt genau eins an; jede Zelle im Bild wird getroffen; ein „+“ an der Stelle des bisherigen „+“ mit dem Blatt „Neu“
//   darüber; der erste Tipp auf ein Element öffnet die Details und schreibt (r14-et, Robin N310, L-78; von r14-al1 bis dahin, E40 (2),
//   schrieb erst der zweite); ist der Titel offen, wirkt der nächste Tipp sofort.
// - mobile (390): kein Anlege-Knopf im Kopf eines Abschnitts, der leere Abschnitt eine ruhige Fläche ohne Knöpfe, ein Tipp darauf
//   wählt nichts; das „+“ öffnet das Blatt von unten mit der Spalte des obersten ganz sichtbaren Abschnitts.

import type { Page } from '@playwright/test';

import { expect, gotoReady, onScreen, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const TITLE_FIELD = 'textarea[aria-label="Titel bearbeiten"]';
const W41 = '2026-W41';
/** The seed's today (fixtures FIXED_NOW, a Friday). */
const TODAY = '2026-10-09';

type Stored = { id: string; title: string; week?: string; columnId: string; kind?: string; date?: string; start?: string; end?: string; slotId?: string };

async function storedItems(page: Page): Promise<Stored[]> {
  return page.evaluate(
    () =>
      new Promise<Stored[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction('items').objectStore('items').getAll();
          all.onsuccess = () => {
            db.close();
            resolve(all.result as Stored[]);
          };
          all.onerror = () => reject(all.error);
        };
      }),
  );
}

async function newItems(page: Page, before: Stored[]): Promise<Stored[]> {
  const known = new Set(before.map((i) => i.id));
  return (await storedItems(page)).filter((i) => !known.has(i.id));
}

interface CellInView {
  key: string;
  week: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The lowest card's foot in the cell (its top without cards). */
  lowest: number;
  /** The field's box (the two buttons). */
  field: { x: number; y: number; w: number; h: number };
}

/** The board's cells wholly in view below the heads and above `bottomInset` (`partly`: every cell whose field is in view). */
async function cellsInView(page: Page, bottomInset = 24, partly = false): Promise<CellInView[]> {
  return page.evaluate(
    ({ scene, inset, part }) => {
      const head = document.querySelector(`${scene} [data-colhead]`)?.getBoundingClientRect().bottom ?? 100;
      const out: CellInView[] = [];
      for (const cell of document.querySelectorAll<HTMLElement>(`${scene} [data-boardcell][data-addcell]`)) {
        const r = cell.getBoundingClientRect();
        if (r.width < 40 || r.left < 0 || r.right > innerWidth) continue;
        if (part ? r.bottom - 8 > innerHeight - inset || r.bottom - 50 < head : r.top < head || r.bottom > innerHeight - inset) continue;
        const key = cell.getAttribute('data-addcell') ?? '';
        let lowest = r.top;
        for (const c of cell.closest('[data-boardweek]')!.querySelectorAll<HTMLElement>('[data-itemid]')) {
          const b = c.getBoundingClientRect();
          if (b.width > 0 && b.left >= r.left - 1 && b.right <= r.right + 1) lowest = Math.max(lowest, b.bottom);
        }
        const f = document.querySelector(`${scene} [data-addcell="${key}"]:not([data-boardcell])`)!.getBoundingClientRect();
        out.push({ key, week: key.split('/')[0], x: r.left, y: r.top, w: r.width, h: r.height, lowest, field: { x: f.left, y: f.top, w: f.width, h: f.height } });
      }
      return out;
    },
    { scene: SCENE, inset: bottomInset, part: partly },
  );
}

/** Scrolls the board so that the row of `week` ends at `share` of the window's height (its fields in view). */
async function rowFootTo(page: Page, week: string, share = 0.75): Promise<void> {
  await page.evaluate(
    ({ scene, w, s }) => {
      const row = document.querySelector<HTMLElement>(`${scene} [data-boardweek="${w}"]`)!;
      const nodes = [...document.querySelectorAll<HTMLElement>(`${scene} div`)].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      nodes.sort((a, b) => b.scrollHeight - a.scrollHeight);
      nodes[0].scrollTop += row.getBoundingClientRect().bottom - innerHeight * s;
    },
    { scene: SCENE, w: week, s: share },
  );
  await page.waitForTimeout(600);
}

/** The ring of a chosen area (`data-arearing`, the cell's or a compartment's) shows. */
const ringShown = (page: Page, key: string) => page.locator(`${SCENE} [data-arearing="${key}"]`).evaluate((el) => Number(getComputedStyle(el).opacity) > 0.99);
/** The key of the area whose ring shows ('' = none). */
const chosenKey = (page: Page) =>
  page.evaluate((scene) => [...document.querySelectorAll<HTMLElement>(`${scene} [data-arearing]`)].find((e) => Number(getComputedStyle(e).opacity) > 0.5)?.getAttribute('data-arearing') ?? '', SCENE);
/** A cell's field and its two buttons. */
const fieldOf = (page: Page, key: string) => page.locator(`${SCENE} [data-addcell="${key}"]:not([data-boardcell])`);
const button = (page: Page, key: string, kind: 'task' | 'event') => fieldOf(page, key).locator(`[data-addkind="${kind}"]`);
/** A button's face: box, opacity, edge colour. */
const face = (page: Page, key: string, kind: 'task' | 'event') =>
  button(page, key, kind)
    .locator('[data-addface]')
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return { x: r.left, y: r.top, w: r.width, h: r.height, opacity: Number(s.opacity), edge: s.borderTopColor };
    });

/**
 * A free point of a cell with the mouse: in its left padding strip (cards stand 8 px in), between its first card's top and its field.
 * At the touch a card's target reaches into that strip – there the free points are below the cards and the field's own 44 px.
 */
const sidePoint = (c: CellInView) => ({ x: c.x + 3, y: Math.round((c.y + c.field.y) / 2) });
/** The field's middle (at the touch the hidden field's box chooses its cell; with the mouse it would create). */
const fieldPoint = (c: CellInView) => ({ x: c.field.x + c.field.w / 2, y: c.field.y + c.field.h / 2 });
/** The free room under the last card, above the field (undefined in a flat cell). */
const underCards = (c: CellInView) => (c.field.y - c.lowest >= 14 ? { x: c.x + c.w / 2, y: Math.round((c.lowest + c.field.y) / 2) } : undefined);

async function pressAt(page: Page, touch: boolean, p: { x: number; y: number }): Promise<void> {
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

/**
 * A free point of the first cell whose field is in view (Nachbesserung: also where no row stands wholly in view – 1024 × 768, the
 * board beside closed details): at the touch the hidden field (it chooses its cell), with the mouse under the cards or in the left
 * strip above the field.
 */
async function freePoint(page: Page, touch: boolean): Promise<{ key: string; p: { x: number; y: number } }> {
  await rowFootTo(page, W41);
  const cells = await cellsInView(page, 24, true);
  expect(cells.length, 'a cell with its field in view').toBeGreaterThan(0);
  const hb = await page.locator(`${SCENE} [data-colhead]`).first().boundingBox();
  const top = (hb ? hb.y + hb.height : 100) + 4;
  const c = cells[0];
  if (touch) return { key: c.key, p: fieldPoint(c) };
  const under = underCards(c);
  return { key: c.key, p: under && under.y >= top ? under : { ...sidePoint(c), y: Math.max(top + 10, Math.min(sidePoint(c).y, c.field.y - 10)) } };
}

/** The row's height (it must not grow when an area is chosen: E47 „keine Layoutänderung“). */
const rowHeight = (page: Page, week: string) => page.locator(`${SCENE} [data-boardweek="${week}"]`).evaluate((el) => el.getBoundingClientRect().height);

/**
 * Requirement 1: in every cell in view a press on free area chooses that cell (or one of its compartments). The current week's row
 * is brought up so that its foot – the fields – stands in view (tall rows at 820 px height).
 */
async function expectEveryCellHit(page: Page, touch: boolean): Promise<void> {
  await rowFootTo(page, W41);
  const cells = await cellsInView(page, 24, true);
  expect(cells.length, 'cells with their foot in view').toBeGreaterThan(2);
  const hb = await page.locator(`${SCENE} [data-colhead]`).first().boundingBox();
  const top = (hb ? hb.y + hb.height : 100) + 4;
  const bottom = page.viewportSize()!.height - 4;
  const missed: string[] = [];
  for (const c of cells) {
    const under = underCards(c);
    const side = { ...sidePoint(c), y: Math.max(top + 10, Math.min(sidePoint(c).y, c.field.y - 10)) };
    const points = (touch ? [...(under ? [under] : []), fieldPoint(c)] : [side, ...(under ? [under] : [])]).filter((p) => p.y >= top && p.y <= bottom);
    expect(points.length, `a free point of ${c.key} in view`).toBeGreaterThan(0);
    for (const p of points) {
      // Nachbesserung: the previous area's ring gone (it fades – read during its fade it counted the previous cell's ring as a hit)
      await page.keyboard.press('Escape');
      await expect.poll(() => chosenKey(page)).toBe('');
      await pressAt(page, touch, p);
      await expect.poll(() => chosenKey(page), { timeout: 3000 }).not.toBe('').catch(() => undefined);
      const key = await chosenKey(page);
      // a press that chose an element instead (its details open) is a miss too
      const element = (await page.locator('[data-panel="details"]').filter({ visible: true }).count()) > 0 || page.url().includes('item');
      if (element) {
        missed.push(`${c.key} @${Math.round(p.x)},${Math.round(p.y)} → ein Element`);
        await page.keyboard.press('Escape');
        await page.keyboard.press('Escape');
      } else if (key !== c.key && !key.startsWith(`${c.key}/`)) missed.push(`${c.key} @${Math.round(p.x)},${Math.round(p.y)} → „${key}“`);
      await page.waitForTimeout(touch ? 360 : 0);
    }
  }
  test.info().annotations.push({ type: 'treffer', description: `${cells.length} Zellen, verfehlt: ${missed.length}` });
  expect(missed, 'every cell is hit on its free area').toEqual([]);
}

test.describe('Fläche wählen · Maus (r14-al1, E47, E40 (4))', { tag: ['@desktop', '@board'] }, () => {
  test('ein Klick auf freie Fläche wählt sie: Ton, Ring innen, zwei gleich große gerahmte Knöpfe 28 px – nichts angelegt, die Zeile wächst nicht', async ({ page }) => {
    await gotoReady(page, '/');
    const before = await storedItems(page);
    const [c] = (await cellsInView(page)).filter((x) => underCards(x));
    const h = await rowHeight(page, c.week);
    const restBg = await page.locator(`${SCENE} [data-boardcell][data-addcell="${c.key}"]`).evaluate((el) => getComputedStyle(el).backgroundColor);
    await pressAt(page, false, underCards(c)!);
    await expect.poll(() => ringShown(page, c.key)).toBe(true);
    // the mouse leaves: the chosen area keeps its buttons (they no longer follow the pointer only)
    await page.mouse.move(5, 5);
    const [task, event] = [await face(page, c.key, 'task'), await face(page, c.key, 'event')];
    for (const f of [task, event]) {
      expect(f.opacity).toBe(1);
      expect(f.h, 'the mouse face is 28 px').toBe(28);
      expect(f.edge, 'framed').not.toBe('rgba(0, 0, 0, 0)');
    }
    expect(Math.abs(task.w - event.w), 'equal halves').toBeLessThanOrEqual(1);
    expect(await page.locator(`${SCENE} [data-boardcell][data-addcell="${c.key}"]`).evaluate((el) => getComputedStyle(el).backgroundColor), 'the tone of the choice').not.toBe(restBg);
    expect(await rowHeight(page, c.week), 'the row keeps its height').toBe(h);
    // the ring inside the cell, nothing outside it
    const ring = await page.locator(`${SCENE} [data-arearing="${c.key}"]`).boundingBox();
    expect(ring!.x).toBeGreaterThanOrEqual(c.x);
    expect(ring!.x + ring!.width).toBeLessThanOrEqual(c.x + c.w + 0.5);
    expect(ring!.y + ring!.height).toBeLessThanOrEqual(c.y + c.h + 0.5);
    expect((await newItems(page, before)).length, 'nothing is created by choosing').toBe(0);
  });

  test('ein Klick auf „Aufgabe“ der gewählten Fläche legt genau eins in dieser Zelle an und hebt die Wahl auf', async ({ page }) => {
    await gotoReady(page, '/');
    const [c] = (await cellsInView(page)).filter((x) => underCards(x));
    await pressAt(page, false, underCards(c)!);
    await expect.poll(() => ringShown(page, c.key)).toBe(true);
    const before = await storedItems(page);
    await button(page, c.key, 'task').click();
    await expect.poll(async () => (await newItems(page, before)).length).toBe(1);
    const [made] = await newItems(page, before);
    expect(made).toMatchObject({ title: 'Neue Aufgabe', week: c.week, columnId: c.key.split('/')[1] });
    expect(made.date, 'a task keeps no day').toBeUndefined();
    await expect.poll(() => chosenKey(page)).toBe('');
  });

  test('Esc, ein Klick daneben (KW-Spalte) und ein Klick auf ein Element heben die Wahl auf; die Wahl eines Elements hebt sie auf', async ({ page }) => {
    await gotoReady(page, '/');
    const [c] = (await cellsInView(page)).filter((x) => underCards(x));
    // where the cell stands now (an element's details in the flow move the board)
    const choose = async () => {
      await page.waitForTimeout(400);
      const now = (await cellsInView(page)).find((x) => x.key === c.key) ?? c;
      await pressAt(page, false, underCards(now) ?? sidePoint(now));
      await expect.poll(() => ringShown(page, c.key)).toBe(true);
    };
    await choose();
    await page.keyboard.press('Escape');
    await expect.poll(() => chosenKey(page)).toBe('');
    await choose();
    // beside: the week column of its row
    const kw = await page.locator(`${SCENE} [data-boardweek="${c.week}"]`).boundingBox();
    await page.mouse.click(kw!.x + 20, c.y + c.h - 20);
    await expect.poll(() => chosenKey(page)).toBe('');
    await choose();
    const card = page.locator(`${SCENE} [data-itemid]`).filter({ visible: true }).first();
    await card.click({ position: { x: 24, y: 10 } });
    await expect.poll(() => chosenKey(page)).toBe('');
    // and the other way round: a chosen area lets the element's selection go (the details close, D11) – a cell where the board
    // stands now beside the open details
    await expect(page.locator('[data-panel="details"]').filter({ visible: true })).toHaveCount(1);
    // the click opened the title in the card (V029): Esc ends it, the element stays chosen and its details open
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} textarea[aria-label="Titel bearbeiten"]`)).toHaveCount(0);
    await page.waitForTimeout(600);
    // r14-et: under load the panel still glides after that time, and the point 3 px inside a moving cell is beside it at the press –
    // wait until the cells stand
    const cellLeft = () => page.evaluate((scene) => document.querySelector(`${scene} [data-boardcell][data-addcell]`)?.getBoundingClientRect().left ?? 0, SCENE);
    const glide = async () => {
      const x = await cellLeft();
      await page.waitForTimeout(120);
      return Math.abs((await cellLeft()) - x);
    };
    await expect.poll(glide, { message: 'the board rests beside the panel' }).toBeLessThan(0.1);
    // the first point in the window whose element is a cell's free surface
    const other = await page.evaluate((scene) => {
      for (const cell of document.querySelectorAll<HTMLElement>(`${scene} [data-boardcell][data-addcell]`)) {
        const r = cell.getBoundingClientRect();
        for (const y of [r.bottom - 50, r.top + r.height / 2, r.top + 20]) {
          const x = r.left + 3;
          if (x < 0 || x > innerWidth || y < 0 || y > innerHeight) continue;
          if (document.elementFromPoint(x, y) === cell) return { key: cell.getAttribute('data-addcell') ?? '', x, y };
        }
      }
      return null;
    }, SCENE);
    expect(other, 'a free point beside the open details').not.toBeNull();
    // Nachbesserung (R14-AL1-G2; G5 „was ist, wenn das Seitenmenü offen ist“): the first click only closes the details – the board
    // takes their width back and glides, the cell that was under the pointer lies elsewhere now; the next click chooses
    await pressAt(page, false, other!);
    await expect(page.locator('[data-panel="details"]').filter({ visible: true })).toHaveCount(0);
    await expect(page.locator(`${SCENE} textarea[aria-label="Titel bearbeiten"]`)).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await chosenKey(page), 'the closing click chooses nothing').toBe('');
    const next = await freePoint(page, false);
    await pressAt(page, false, next.p);
    await expect.poll(async () => (await chosenKey(page)).startsWith(next.key)).toBe(true);
  });

  test('schmale Spalten (168 px, wie 1024 mit fünf Spalten): die Wörter gehen vor den Zeichen – „Aufgabe“ und „Termin“ ohne Kreis und Kalender (R14-AL1-G3)', async ({ page }) => {
    // 780 px with four columns: narrow board – (780 − 72 − 3 × 12) / 4 = 168 (as r13-g11); the 1024-px board of the Werbe-Daten has
    // five columns of ≈ 165 px
    await page.setViewportSize({ width: 780, height: 900 });
    await gotoReady(page, '/');
    const { key, p } = await freePoint(page, false);
    await pressAt(page, false, p);
    await expect.poll(async () => (await chosenKey(page)).startsWith(key)).toBe(true);
    const c = { key };
    await expect(fieldOf(page, c.key)).toHaveAttribute('data-addfaces', 'W');
    for (const [kind, word] of [['task', 'Aufgabe'], ['event', 'Termin']] as const) {
      const f = button(page, c.key, kind).locator('[data-addface]');
      await expect(f).toHaveText(word);
      await expect(f.locator('svg'), `no symbol beside „${word}“`).toHaveCount(0);
      // the word whole in its face
      expect(await f.evaluate((el) => {
        const t = el.querySelector('[dir="auto"]') as HTMLElement;
        return t.scrollWidth <= t.clientWidth + 0.5 && t.getBoundingClientRect().right <= el.getBoundingClientRect().right;
      })).toBe(true);
    }
  });

  test('ein Doppelklick auf freie Fläche legt nichts an (E40 (4): nur ein sichtbarer Knopf legt an)', async ({ page }) => {
    await gotoReady(page, '/');
    const [c] = (await cellsInView(page)).filter((x) => underCards(x));
    const before = await storedItems(page);
    const p = underCards(c)!;
    await page.mouse.dblclick(p.x, p.y);
    await expect.poll(() => ringShown(page, c.key)).toBe(true);
    await page.waitForTimeout(600);
    expect((await newItems(page, before)).length).toBe(0);
  });

  test('1440: jede Zelle im Bild wird mit einem Klick auf ihre freie Fläche gewählt (Anforderung 1)', async ({ page }) => {
    await gotoReady(page, '/');
    await expectEveryCellHit(page, false);
  });

  test('ein Termin aus dem Board hat Tag und Uhrzeit (E50): in der laufenden Woche heute ab der nächsten vollen Stunde, in einer anderen Montag 09:00', async ({ page }) => {
    await gotoReady(page, '/');
    await rowFootTo(page, W41);
    const cells = await cellsInView(page, 24, true);
    const current = cells.find((c) => c.week === W41)!;
    expect(current, 'a cell of the current week in view').toBeDefined();
    let before = await storedItems(page);
    await page.mouse.move(current.field.x + 4, current.field.y + current.field.h / 2);
    await button(page, current.key, 'event').click();
    await expect.poll(async () => (await newItems(page, before)).length).toBe(1);
    const [now] = await newItems(page, before);
    expect(now).toMatchObject({ kind: 'event', week: W41, date: TODAY });
    expect(now.start).toMatch(/^\d\d:00$/);
    expect(now.end! > now.start!, 'the default duration after it').toBe(true);
    await page.keyboard.press('Escape');
    // a later week: its Monday at 09:00 – the next row brought into view
    await rowFootTo(page, '2026-W42');
    const later = (await cellsInView(page, 24, true)).find((c) => c.week === '2026-W42');
    expect(later, 'a cell of KW 42 in view').toBeDefined();
    before = await storedItems(page);
    await page.mouse.move(later!.field.x + 4, later!.field.y + later!.field.h / 2);
    await button(page, later!.key, 'event').click();
    await expect.poll(async () => (await newItems(page, before)).length).toBe(1);
    const [other] = await newItems(page, before);
    expect(other).toMatchObject({ kind: 'event', week: later!.week, start: '09:00' });
    expect(other.date, 'the Monday of its week').toBe(await page.evaluate((w) => {
      const [y, n] = w.split('-W').map(Number);
      const jan4 = new Date(Date.UTC(y, 0, 4));
      const monday = new Date(jan4.getTime() - ((jan4.getUTCDay() + 6) % 7) * 864e5 + (n - 1) * 7 * 864e5);
      return monday.toISOString().slice(0, 10);
    }, later!.week));
  });
});

test.describe('Fläche wählen · iPad (r14-al1, E47, E48; r14-et, N310)', { tag: ['@ipad', '@board'] }, () => {
  test('der erste Tipp wählt die Fläche, die Knöpfe sind 44-px-Ziele und lesbar; der zweite legt einen Termin an; ein schneller Doppeltipp auf „Aufgabe“ legt genau eins an', async ({ page }) => {
    await gotoReady(page, '/');
    const [c] = (await cellsInView(page, 120)).filter((x) => underCards(x));
    const before = await storedItems(page);
    await pressAt(page, true, underCards(c)!);
    await expect.poll(() => ringShown(page, c.key)).toBe(true);
    for (const kind of ['task', 'event'] as const) {
      await expectTouchZiel(button(page, c.key, kind), 44, { name: `${kind} in ${c.key}` });
      await expectLesbar(button(page, c.key, kind).locator('[dir="auto"]').first(), { name: `Wort ${kind}` });
    }
    expect((await newItems(page, before)).length).toBe(0);
    const ev = (await button(page, c.key, 'event').boundingBox())!;
    await page.touchscreen.tap(ev.x + ev.width / 2, ev.y + ev.height / 2);
    await expect.poll(async () => (await newItems(page, before)).length).toBe(1);
    expect((await newItems(page, before))[0]).toMatchObject({ kind: 'event', week: c.week });
    // Abnahme (e): choose again, then two quick taps on „Aufgabe“ – exactly one more item
    await page.waitForTimeout(400);
    const mid = await storedItems(page);
    await pressAt(page, true, fieldPoint((await cellsInView(page, 120)).find((x) => x.key === c.key)!));
    await expect.poll(() => ringShown(page, c.key)).toBe(true);
    const tb = (await button(page, c.key, 'task').boundingBox())!;
    await page.touchscreen.tap(tb.x + tb.width / 2, tb.y + tb.height / 2);
    await page.touchscreen.tap(tb.x + tb.width / 2, tb.y + tb.height / 2);
    await page.waitForTimeout(800);
    expect((await newItems(page, mid)).filter((i) => i.title === 'Neue Aufgabe').length, 'one tap, one item').toBe(1);
  });

  // Nachbesserung r14-al1: R14-AL1-B2/G7 (the hit button kept the focus and stood grey – „vorgewählt“), R14-AL1-G1 (in the corner the
  // „+“ covered the chosen cell's „Termin“), R14-AL1-G2 (with the details open the cell under the finger was another one a moment later)
  test('der erste Tipp auf das verborgene Feld: beide Knöpfe gleich (keiner vorgewählt); solange gewählt, tritt das „+“ zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const [c] = await cellsInView(page, 120);
    const plus = page.locator(`${SCENE} [data-createnew]`);
    const plusState = () => plus.evaluate((el) => ({ opacity: Number(getComputedStyle(el).opacity), events: getComputedStyle(el).pointerEvents }));
    expect(await plusState()).toEqual({ opacity: 1, events: 'auto' });
    await pressAt(page, true, fieldPoint(c));
    await expect.poll(() => ringShown(page, c.key)).toBe(true);
    await page.waitForTimeout(300);
    const fills = await Promise.all((['task', 'event'] as const).map((k) => button(page, c.key, k).locator('[data-addface]').evaluate((el) => getComputedStyle(el).backgroundColor)));
    expect(fills[0], 'both faces alike – the tapped one is not marked').toBe(fills[1]);
    // the „+“ gives way: invisible, and a press there reaches what lies below
    await expect.poll(plusState).toEqual({ opacity: 0, events: 'none' });
    await page.keyboard.press('Escape');
    await expect.poll(plusState).toEqual({ opacity: 1, events: 'auto' });
  });

  test('mit offenen Details schließt der erste Tipp auf freie Fläche nur die Details; der nächste wählt (R14-AL1-G2)', async ({ page }) => {
    await gotoReady(page, '/');
    const card = page.locator(`${SCENE} [data-itemid]`).filter({ visible: true }).first();
    await card.tap({ position: { x: 24, y: 10 } });
    const details = page.locator('[data-panel="details"]').filter({ visible: true });
    await expect(details.first()).toBeVisible();
    await page.waitForTimeout(600);
    const first = await freePoint(page, true);
    await pressAt(page, true, first.p);
    await expect(details).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await chosenKey(page), 'the closing tap chooses nothing').toBe('');
    const next = await freePoint(page, true);
    await pressAt(page, true, next.p);
    await expect.poll(async () => (await chosenKey(page)).startsWith(next.key)).toBe(true);
  });

  test('820 hoch und 1180 quer: jede Zelle im Bild wird mit einem Tipp auf ihre freie Fläche gewählt (Anforderung 1)', async ({ page }) => {
    await gotoReady(page, '/');
    await expectEveryCellHit(page, true);
    await page.setViewportSize({ width: 1180, height: 820 });
    await gotoReady(page, '/');
    await expectEveryCellHit(page, true);
  });

  test('ein „+“ an der Stelle des bisherigen „+“; das Blatt „Neu“ darüber mit Spalten und zwei großen Knöpfen; Esc schließt; „Termin“ in Sport legt an', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.locator(`${SCENE} [data-createfab="event"]`)).toHaveCount(0);
    const plus = page.locator(`${SCENE} [data-createnew]`).filter({ visible: true });
    await expect(plus).toHaveCount(1);
    const pb = (await plus.boundingBox())!;
    const vp = page.viewportSize()!;
    // GF7's corner (16 px from the right edge beside the board's scroll bar, the foot 16 px; ± 1 px)
    const barRight = await page.evaluate((scene) => {
      const nodes = [...document.querySelectorAll<HTMLElement>(`${scene} div`)].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
      nodes.sort((a, b) => b.scrollHeight - a.scrollHeight);
      const a = nodes[0];
      return a ? a.offsetWidth - a.clientWidth : 0;
    }, SCENE);
    expect(Math.abs(vp.width - (pb.x + pb.width) - (16 + barRight)), 'right edge').toBeLessThanOrEqual(1);
    expect(Math.abs(vp.height - (pb.y + pb.height) - 16), 'foot').toBeLessThanOrEqual(1);
    await expectTouchZiel(plus.getByRole('button', { name: 'Neu anlegen' }), 44, { name: '„+“' });
    await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await expect(sheet).toBeVisible();
    const sb = (await sheet.boundingBox())!;
    expect(sb.y + sb.height, 'over the „+“').toBeLessThanOrEqual(pb.y + 0.5);
    for (const name of ['Aufgabe', 'Termin']) {
      const b = sheet.getByRole('button', { name: new RegExp(`^${name} in .+, KW \\d+ anlegen$`) });
      await expectTouchZiel(b, 44, { name });
      await expectLesbar(b.locator('[dir="auto"]').first(), { name: `Wort ${name}` });
    }
    for (const chip of await sheet.locator('[data-placepart="columns"] [role="button"]').all()) await expectTouchZiel(chip, 44, { name: 'Spalten-Chip' });
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    // again: the chip „Sport“, „Termin“
    const before = await storedItems(page);
    await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await sheet.getByRole('button', { name: 'Sport', exact: true }).tap();
    await sheet.getByRole('button', { name: /^Termin in Sport, KW \d+ anlegen$/ }).tap();
    await expect.poll(async () => (await newItems(page, before)).length).toBe(1);
    const [made] = await newItems(page, before);
    expect(made).toMatchObject({ kind: 'event', title: 'Neuer Termin' });
    expect(made.date && made.start && made.end, 'with day and time (E50)').toBeTruthy();
    await expect(sheet).toHaveCount(0);
  });

  // r14-et (Auftrag runde14-1.1-marke-1 Paket ET; Robin N310 „Der erste Tipp schreibt, überall“; L-78 with N310): from r14-al1 until
  // then (E40 (2)) the first tap opened no title and a second one wrote
  for (const at of [
    { name: 'hoch', size: { width: 820, height: 1180 } },
    { name: 'quer', size: { width: 1180, height: 820 } },
  ]) {
    test(`iPad ${at.name}: der erste Tipp auf ein Element wählt es, öffnet die Details und schreibt gleich im Titel, der Cursor am Ende (N310)`, async ({ page }) => {
      await page.setViewportSize(at.size);
      await gotoReady(page, '/');
      const card = await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 160 } });
      const id = (await card.getAttribute('data-itemid'))!;
      const title = (await storedItems(page)).find((i) => i.id === id)!.title;
      await card.tap({ position: { x: 24, y: 10 } });
      const field = page.locator(`${SCENE} [data-itemid="${id}"] ${TITLE_FIELD}`);
      await expect(field).toBeFocused();
      await expect(page.locator(`[data-panel="details"][data-detailsitem="${id}"]`).filter({ visible: true }).first()).toBeVisible();
      // the tap's compatibility events and the board's glide beside the details have passed: still open, the caret at the end
      await page.waitForTimeout(600);
      await expect(field).toBeFocused();
      expect(await field.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.selectionEnd])).toEqual([title.length, title.length]);
      await expect(page.locator(TITLE_FIELD)).toHaveCount(1);
      await page.keyboard.type('!');
      await page.keyboard.press('Enter');
      await expect.poll(async () => (await storedItems(page)).find((i) => i.id === id)?.title).toBe(`${title}!`);
    });
  }

  // r14-et (grobes Kriterium (a)): with the title open a tap elsewhere acts at once, in one tap – another element writes, the one „+“
  // opens its sheet, free surface closes the details; what was typed is taken over each time
  test('ist der Titel offen, wirkt der nächste Tipp sofort: ein anderes Element schreibt, das „+“ öffnet das Blatt, freie Fläche schließt die Details; das Getippte bleibt', async ({ page }) => {
    await gotoReady(page, '/');
    const a = (await (await onScreen(page.locator(`${SCENE} [data-itemid][data-inline="1"]`), { inset: { top: 200, bottom: 260 } })).getAttribute('data-itemid'))!;
    const title = async (id: string) => (await storedItems(page)).find((i) => i.id === id)?.title;
    const el = (id: string) => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`).first();
    const field = (id: string) => page.locator(`${SCENE} [data-itemid="${id}"] ${TITLE_FIELD}`);
    const tapAndType = async (id: string, text: string) => {
      const was = await title(id);
      await el(id).tap({ position: { x: 8, y: 8 } });
      await expect(field(id)).toBeFocused();
      await page.waitForTimeout(500);
      await page.keyboard.type(text);
      return `${was}${text}`;
    };
    const aTitle = await tapAndType(a, '!');
    // another element beside the open details, wholly in view
    const b = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).evaluateAll((els, first) => {
      for (const e of els) {
        const r = e.getBoundingClientRect();
        const id = e.getAttribute('data-itemid')!;
        if (id !== first && r.width > 0 && r.top > 200 && r.bottom < innerHeight - 260 && document.elementFromPoint(r.left + 8, r.top + 8)?.closest('[data-itemid]') === e) return id;
      }
      return '';
    }, a);
    expect(b, 'another element in view').not.toBe('');
    const bTitle = await tapAndType(b, '?');
    await expect.poll(() => title(a), { message: 'the first title is taken over' }).toBe(aTitle);
    // the „+“, one tap
    const before = await storedItems(page);
    const pb = (await page.locator('[data-createnew]').filter({ visible: true }).first().boundingBox())!;
    await page.touchscreen.tap(pb.x + pb.width / 2, pb.y + pb.height / 2);
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await expect(sheet).toBeVisible();
    await expect.poll(() => title(b), { message: 'the second title is taken over' }).toBe(bTitle);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    expect((await newItems(page, before)).length).toBe(0);
    // free surface, one tap: only the details close, no area is chosen
    const aNext = await tapAndType(a, '.');
    const free = (await cellsInView(page, 120)).map((c) => underCards(c)).find((p) => !!p)!;
    await page.touchscreen.tap(free.x, free.y);
    await expect(page).not.toHaveURL(/item=/);
    await expect(page.locator(TITLE_FIELD)).toHaveCount(0);
    await expect.poll(() => title(a)).toBe(aNext);
    expect(await page.locator(`${SCENE} [data-arearing]`).evaluateAll((els) => els.filter((e) => Number(getComputedStyle(e).opacity) > 0.5).length), 'no area chosen').toBe(0);
  });
});

test.describe('Handy: ein Weg zum Anlegen (r14-al1, E49)', { tag: ['@mobile', '@board'] }, () => {
  test('kein Anlege-Knopf im Abschnittskopf, der leere Abschnitt ruhig ohne Knöpfe; ein Tipp darauf wählt nichts', async ({ page }) => {
    // five weeks of data up to the current one: the next week's sections are empty
    await gotoReady(page, '/?seed=42&weeks=5');
    await gotoReady(page, '/');
    await expect(page.locator('[data-headadds]')).toHaveCount(0);
    await expect(page.locator('[data-emptyadds]')).toHaveCount(0);
    // the heads hold no create button any more (the section's own toggle only)
    for (const head of await page.locator('[data-mpage] [role="button"][aria-label$="geklappt"]').all()) {
      const row = head.locator('xpath=..');
      await expect(row.getByRole('button', { name: /anlegen/ })).toHaveCount(0);
    }
    // an empty section: the next weeks until one shows
    const empty = page.locator('[data-emptysection]').filter({ visible: true });
    for (let i = 0; i < 8 && (await empty.count()) === 0; i++) {
      await page.getByRole('button', { name: 'Folgewoche', exact: true }).first().tap();
      await page.waitForTimeout(700);
    }
    const area = empty.first();
    await area.evaluate((e) => {
      let box = e.parentElement;
      while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight + 1)) box = box.parentElement;
      if (box) box.scrollTop += e.getBoundingClientRect().top - (box.getBoundingClientRect().top + box.clientHeight / 2);
    });
    await page.waitForTimeout(400);
    const ab = (await area.boundingBox())!;
    expect(ab.height, 'as tall as before (48, V101)').toBe(48);
    await expect(area.getByRole('button')).toHaveCount(0);
    // Nachbesserung (R14-AL1-G6; G4 „kein Rahmen im Rahmen“): filled like an empty stage, no (dashed) edge
    expect(await area.evaluate((e) => ({ fill: getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)', edge: parseFloat(getComputedStyle(e).borderTopWidth) || 0 }))).toEqual({ fill: true, edge: 0 });
    const before = await storedItems(page);
    await page.touchscreen.tap(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await page.waitForTimeout(600);
    expect((await newItems(page, before)).length, 'a tap on it creates nothing').toBe(0);
    await expect(page.getByRole('dialog', { name: 'Neu', exact: true })).toHaveCount(0);
  });

  test('das eine „+“ öffnet das Blatt „Neu“ von unten mit der Spalte des obersten ganz sichtbaren Abschnitts; „Aufgabe“ legt dort an', async ({ page }) => {
    await gotoReady(page, '/');
    await expect(page.locator('[data-createfab="event"]')).toHaveCount(0);
    // the topmost section wholly in view (below the head)
    const top = await page.evaluate(() => {
      const heads = [...document.querySelectorAll<HTMLElement>('[data-mpage] [role="button"][aria-label$="geklappt"]')].filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().left >= 0 && e.getBoundingClientRect().left < innerWidth);
      const names = heads.map((e) => ({ name: (e.getAttribute('aria-label') ?? '').split(',')[0], top: e.getBoundingClientRect().top }));
      return names.filter((n) => n.top > 90).sort((a, b) => a.top - b.top)[0]?.name ?? '';
    });
    const plus = page.locator('[data-createnew]').filter({ visible: true }).first();
    await plus.tap();
    const sheet = page.getByRole('dialog', { name: 'Neu', exact: true });
    await expect(sheet).toBeVisible();
    const sb = (await sheet.boundingBox())!;
    const vp = page.viewportSize()!;
    expect(Math.abs(sb.y + sb.height - vp.height), 'from below').toBeLessThanOrEqual(1);
    expect(sb.width, 'over the whole width').toBeGreaterThanOrEqual(vp.width - 1);
    await expect(sheet.getByRole('button', { name: top, exact: true }), `the chip of „${top}“ chosen`).toHaveAttribute('aria-pressed', 'true');
    for (const name of ['Aufgabe', 'Termin']) {
      const b = sheet.getByRole('button', { name: new RegExp(`^${name} in ${top}, KW \\d+ anlegen$`) });
      await expectTouchZiel(b, 44, { name });
      await expectLesbar(b.locator('[dir="auto"]').first(), { name: `Wort ${name}` });
    }
    const before = await storedItems(page);
    await sheet.getByRole('button', { name: new RegExp(`^Aufgabe in ${top}, KW \\d+ anlegen$`) }).tap();
    await expect.poll(async () => (await newItems(page, before)).length).toBe(1);
    expect((await newItems(page, before))[0]).toMatchObject({ title: 'Neue Aufgabe', week: W41 });
  });
});
