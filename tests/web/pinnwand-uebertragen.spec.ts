// Cards onto another pinboard and „Alle auswählen“ (r14-pt, Auftrag runde14-1.0.2-teil-d Paket PT, E61, Abnahme (c); Robin N222 „im
// Großen und Ganzen von den Funktionen bleibt das ident“):
// - The card menu offers „Auf Pinnwand kopieren …“ and „Auf Pinnwand verschieben …“ for every kind of card (element, note, document,
//   image) and for a choice of several – by right click, with „⋯“, at the touch by holding the card and letting go without moving
//   (E26). Each opens one sheet with the pinboards: beside the card, in the phone's operation from below; the own pinboard is dimmed.
// - One action: one undo step, a toast with „Öffnen“. The card lands on free ground in the middle of the other pinboard's view;
//   connections between moved cards come along, the others fall away; a copy takes none.
// - „Alle auswählen“: in the menu of the free area (a finger held there, a right click) and in the menu „Ansicht“ – as Strg+A.
// The rules themselves (place, connections, what lies there already): Vitest, tests/unit/canvasTransfer.test.ts.

import type { Locator, Page } from '@playwright/test';

import { ansichtMenue } from './ansicht';
import { boxOf, expect, gotoReady, openCanvasAt, type Point, test, touchDrag } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SCENE = '[data-tabscene="active"]';
const HOME = 'canvas-allgemein';
const OTHER = 'canvas-urlaub';
const PICTURE = 'sha256-uebertragen';
const COPY = 'Auf Pinnwand kopieren …';
const MOVE = 'Auf Pinnwand verschieben …';
const KINDS = ['item', 'note', 'document', 'image'] as const;
type Kind = (typeof KINDS)[number];
interface CardRow {
  id: string;
  canvasId: string;
  kind: Kind;
  refId: string;
  x: number;
  y: number;
  width: number;
  height?: number;
}
interface EdgeRow {
  canvasId: string;
  fromCardId: string;
  toCardId: string;
  label?: string;
}

async function readStore<T>(page: Page, name: string): Promise<T[]> {
  return page.evaluate(
    (store) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction(store, 'readonly').objectStore(store).getAll();
          get.onsuccess = () => {
            db.close();
            resolve(get.result as T[]);
          };
          get.onerror = () => reject(get.error);
        };
      }),
    name,
  );
}

/** Clears the stores named in `clear`, then puts the rows. */
async function putRecords(page: Page, clear: string[], rows: Record<string, object[]>): Promise<void> {
  await page.evaluate(
    ({ clear, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction([...new Set([...clear, ...Object.keys(rows)])], 'readwrite');
          for (const name of clear) tx.objectStore(name).clear();
          for (const [name, list] of Object.entries(rows)) for (const r of list) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { clear, rows },
  );
}

/** One card of every kind on „Allgemein“ (an element, a note, a document, an image), „Urlaub“ empty; both in view at `zoom`. */
async function start(page: Page, opts: { zoom?: number; only?: boolean; there?: object[] } = {}): Promise<Record<Kind, string>> {
  await gotoReady(page, '/');
  const seeded = await readStore<CardRow>(page, 'canvas_cards');
  const at = (await page.evaluate(() => Date.now())) - 60_000;
  const spot: Record<Kind, object> = {
    item: { x: 40, y: 40, width: 220, z: 'a1' },
    note: { x: 320, y: 40, width: 240, height: 96, z: 'a2' },
    document: { x: 40, y: 200, width: 280, height: 136, z: 'a3' },
    image: { x: 360, y: 200, width: 200, z: 'a4' },
  };
  const targetOf: Record<Kind, string> = { item: 'item', note: 'doc', document: 'doc', image: 'asset' };
  const cards = KINDS.map((kind): CardRow => {
    const refId = kind === 'image' ? PICTURE : seeded.find((c) => c.kind === kind)!.refId;
    return { id: `${HOME}~${targetOf[kind]}~${refId}`, canvasId: HOME, kind, refId, collapsed: false, createdAt: at, updatedAt: at, ...spot[kind] } as unknown as CardRow;
  });
  const asset = { id: PICTURE, kind: 'image', mime: 'image/png', bytes: 100, width: 320, height: 200, origin: { source: 'picker' }, alt: 'Strand', createdAt: at, updatedAt: at };
  const pinboards = opts.only ? [] : [{ id: OTHER, title: 'Urlaub', order: 1, createdAt: at, updatedAt: at }];
  await putRecords(page, ['canvas_cards', 'canvas_edges'], { canvas_cards: [...cards, ...(opts.there ?? [])], assets: [asset], canvases: pinboards });
  const zoom = opts.zoom ?? 1;
  await openCanvasAt(page, { x: -20 / zoom - 20, y: -90 / zoom, zoom }, 4);
  return Object.fromEntries(cards.map((c) => [c.kind, c.id])) as Record<Kind, string>;
}

const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const cardMenu = (page: Page): Locator => page.getByRole('menu', { name: /^Karte/ });
const sheetOf = (page: Page, mode: 'copy' | 'move'): Locator => page.getByRole('dialog', { name: mode === 'copy' ? 'Auf Pinnwand kopieren' : 'Auf Pinnwand verschieben', exact: true });
const toast = (page: Page): Locator => page.locator('[data-toast]');
const onCanvas = async (page: Page, canvasId: string): Promise<CardRow[]> => (await readStore<CardRow>(page, 'canvas_cards')).filter((c) => c.canvasId === canvasId);
const kindsOn = async (page: Page, canvasId: string): Promise<string[]> => (await onCanvas(page, canvasId)).map((c) => c.kind).sort();
const press = (page: Page, target: Locator, touch: boolean): Promise<void> => (touch ? target.tap() : target.click());

/** A point on the card where a press is the card's own (its upper middle: no grip, no checkbox). */
async function pointOn(page: Page, id: string): Promise<Point> {
  const b = await boxOf(cardOf(page, id));
  return { x: Math.round(b.x + b.width * 0.6), y: Math.round(b.y + b.height / 2) };
}

/** Right click on the card: its menu. */
async function menuByRightClick(page: Page, id: string): Promise<Locator> {
  const p = await pointOn(page, id);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await expect(cardMenu(page)).toBeVisible();
  return cardMenu(page);
}

/** The card is lifted once the delete zone of the surface shows (it stands only while a card is held). */
async function lifted(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const t0 = performance.now();
        const step = () => {
          const zone = document.querySelector<HTMLElement>('[data-tabscene="active"] [data-canvaszone]');
          if (zone && Number(getComputedStyle(zone).opacity) > 0.01) return resolve();
          if (performance.now() - t0 > 4000) return reject(new Error('die Karte hob sich nicht'));
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

/** One finger over CDP: down at `at`, `during`, up – without a move. */
async function holdAt(page: Page, at: Point, during: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y, id: 1 }] });
    await during();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** Held until it lifts and let go without moving: its menu (E26). */
async function menuByHold(page: Page, id: string): Promise<Locator> {
  await holdAt(page, await pointOn(page, id), () => lifted(page));
  await expect(cardMenu(page), 'Halten und Loslassen öffnet das Kartenmenü').toBeVisible();
  return cardMenu(page);
}

/** A point of the surface with no card, no island and no control. */
async function freePoint(page: Page): Promise<Point> {
  const p = await page.evaluate(() => {
    const surface = document.querySelector<HTMLElement>('[data-tabscene="active"] [data-canvas="1"]')!;
    const r = surface.getBoundingClientRect();
    const cards = [...surface.querySelectorAll<HTMLElement>('[data-canvascard]')].map((c) => c.getBoundingClientRect());
    for (let y = r.bottom - 120; y > r.top + 80; y -= 10)
      for (let x = r.left + 60; x < r.right - 60; x += 10) {
        const el = document.elementFromPoint(x, y);
        if (!el || !surface.contains(el) || el.closest('[data-cardcontrols], [data-canvasisland]')) continue;
        if (cards.every((c) => x < c.left - 60 || x > c.right + 60 || y < c.top - 60 || y > c.bottom + 60)) return { x, y };
      }
    return null;
  });
  if (!p) throw new Error('keine freie Stelle auf der Pinnwand');
  return p;
}

const chosen = (page: Page): Promise<number> => page.locator(`${SCENE} [data-canvascard][data-chosen="1"]`).count();

/** Chooses a row of the card menu and a pinboard of its sheet. */
async function transfer(page: Page, menu: Locator, mode: 'copy' | 'move', touch: boolean, pinboard = 'Urlaub'): Promise<void> {
  await press(page, menu.getByRole('menuitem', { name: mode === 'copy' ? COPY : MOVE }), touch);
  const sheet = sheetOf(page, mode);
  await expect(sheet).toBeVisible();
  await expect(page.getByRole('menu', { name: /^Karte/ })).toHaveCount(0);
  await press(page, sheet.getByRole('menuitem', { name: new RegExp(pinboard) }), touch);
  await expect(sheet).toHaveCount(0);
}

/** Takes the last action back with the toast's button. */
async function undoByToast(page: Page, touch: boolean): Promise<void> {
  await press(page, toast(page).getByRole('button', { name: 'Rückgängig' }), touch);
}

test.describe('Karten auf eine andere Pinnwand · Maus', { tag: ['@desktop', '@pinnwand', '@menue'] }, () => {
  test('jede Kartenart: verschieben, ein Rückgängig, wieder da; die eigene Pinnwand ist nicht wählbar', async ({ page }) => {
    const ids = await start(page);
    for (const kind of KINDS) {
      const before = (await onCanvas(page, HOME)).find((c) => c.kind === kind)!;
      const menu = await menuByRightClick(page, ids[kind]);
      await press(page, menu.getByRole('menuitem', { name: MOVE }), false);
      const sheet = sheetOf(page, 'move');
      await expect(sheet.getByRole('menuitem', { name: 'Allgemein – hier' }), `${kind}: die eigene Pinnwand`).toBeDisabled();
      await sheet.getByRole('menuitem', { name: 'Auf „Urlaub“ verschieben' }).click();
      await expect(sheet).toHaveCount(0);
      await expect(toast(page)).toContainText('Karte auf „Urlaub“ verschoben');
      await expect(toast(page).getByRole('button', { name: 'Öffnen' })).toBeVisible();
      await expect.poll(() => kindsOn(page, OTHER), { message: `${kind}: auf „Urlaub“` }).toEqual([kind]);
      const moved = (await onCanvas(page, OTHER))[0];
      expect([moved.refId, moved.width, moved.height], `${kind}: dieselbe Sache in ihrer Größe`).toEqual([before.refId, before.width, before.height]);
      await expect(cardOf(page, ids[kind]), `${kind}: hier ist sie weg`).toHaveCount(0);
      await page.keyboard.press('Control+z');
      await expect(cardOf(page, ids[kind]), `${kind}: ein Rückgängig bringt sie zurück`).toBeVisible();
      await expect.poll(() => kindsOn(page, OTHER), { message: `${kind}: „Urlaub“ wieder leer` }).toEqual([]);
      const back = (await onCanvas(page, HOME)).find((c) => c.kind === kind)!;
      expect([back.x, back.y]).toEqual([before.x, before.y]);
    }
  });

  test('eine Auswahl mit Verbindungen: verschieben nimmt die innere mit, „Öffnen“ zeigt die Karten gewählt auf „Urlaub“; kopieren nimmt keine mit', async ({ page }) => {
    const ids = await start(page);
    const at = (await page.evaluate(() => Date.now())) - 50_000;
    const edge = (id: string, from: string, to: string, label?: string) => ({ id: `${HOME}~edge~${id}`, canvasId: HOME, fromCardId: from, toCardId: to, ends: 'end', label, createdAt: at, updatedAt: at });
    await putRecords(page, [], { canvas_edges: [edge('1'.repeat(32), ids.item, ids.note, 'davor'), edge('2'.repeat(32), ids.note, ids.document)] });
    await page.reload();
    await expect(cardOf(page, ids.note)).toBeVisible({ timeout: 60_000 });
    // the element and the note: a click, then Umschalt + click
    const a = await pointOn(page, ids.item);
    const b = await pointOn(page, ids.note);
    await page.mouse.click(a.x, a.y);
    await page.keyboard.down('Shift');
    await page.mouse.click(b.x, b.y);
    await page.keyboard.up('Shift');
    await expect.poll(() => chosen(page)).toBe(2);

    // copied: the cards, no connection
    await transfer(page, await menuByRightClick(page, ids.note), 'copy', false);
    await expect(toast(page)).toContainText('2 Karten auf „Urlaub“ kopiert');
    await expect.poll(() => kindsOn(page, OTHER)).toEqual(['item', 'note']);
    const note = (await onCanvas(page, OTHER)).find((c) => c.kind === 'note')!;
    expect(note.refId, 'die Kopie einer Notiz ist eine neue Notiz').not.toBe((await onCanvas(page, HOME)).find((c) => c.kind === 'note')!.refId);
    expect((await readStore<EdgeRow>(page, 'canvas_edges')).map((e) => e.canvasId)).toEqual([HOME, HOME]);
    await undoByToast(page, false);
    await expect.poll(() => kindsOn(page, OTHER)).toEqual([]);

    // moved: the connection between the two comes along, the one to the document falls away
    await transfer(page, await menuByRightClick(page, ids.note), 'move', false);
    await expect(toast(page)).toContainText('2 Karten auf „Urlaub“ verschoben');
    await expect.poll(() => kindsOn(page, OTHER)).toEqual(['item', 'note']);
    await expect.poll(async () => (await readStore<EdgeRow>(page, 'canvas_edges')).map((e) => [e.canvasId, e.label])).toEqual([[OTHER, 'davor']]);
    expect(await chosen(page), 'die verschobenen Karten sind hier nicht mehr gewählt').toBe(0);
    const there = await onCanvas(page, OTHER);
    const gap = (k: Kind, rows: CardRow[]) => rows.find((c) => c.kind === k)!;
    expect(gap('note', there).x - gap('item', there).x, 'ihre Anordnung bleibt').toBe(280);
    await toast(page).getByRole('button', { name: 'Öffnen' }).click();
    await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(2);
    await expect.poll(() => chosen(page), { message: '„Öffnen“: beide gewählt' }).toBe(2);
    const surface = await boxOf(page.locator(`${SCENE} [data-canvas="1"]`));
    for (const c of await page.locator(`${SCENE} [data-canvascard]`).all()) {
      const r = await boxOf(c);
      expect(r.x >= surface.x && r.y >= surface.y && r.x + r.width <= surface.x + surface.width && r.y + r.height <= surface.y + surface.height, 'in der Ansicht').toBe(true);
    }
    await expect(page.locator('[data-panel="details"]'), 'ohne Details-Leiste').toHaveCount(0);
    // one undo takes cards and connections back
    await page.keyboard.press('Control+z');
    await expect.poll(() => kindsOn(page, HOME)).toEqual(['document', 'image', 'item', 'note']);
    await expect.poll(async () => (await readStore<EdgeRow>(page, 'canvas_edges')).map((e) => e.canvasId)).toEqual([HOME, HOME]);
  });

  test('das Blatt: Bauart von „Verschieben nach“ neben der Karte; Tasten; Esc schließt ohne Wirkung; was schon dort liegt, sagt die Zeile; mit einer Pinnwand ein Hinweis', async ({ page }) => {
    const ids = await start(page);
    await menuByRightClick(page, ids.document);
    await cardMenu(page).getByRole('menuitem', { name: COPY }).click();
    const sheet = sheetOf(page, 'copy');
    await expect(sheet).toHaveAttribute('data-transfersheet', 'one');
    const box = await boxOf(sheet);
    expect(box.width).toBe(402);
    const card = await boxOf(cardOf(page, ids.document));
    const apart = box.x >= card.x + card.width - 0.5 || box.x + box.width <= card.x + 0.5 || box.y >= card.y + card.height - 0.5 || box.y + box.height <= card.y + 0.5;
    expect(apart, 'nie auf der Karte').toBe(true);
    for (const name of ['Auf Pinnwand kopieren', 'Urlaub', 'hier']) await expectLesbar(sheet.getByText(name, { exact: true }), { name });
    expect((await boxOf(sheet.getByRole('menuitem', { name: /Urlaub/ }))).height).toBe(36);
    // the first row that can be chosen has the focus; Esc closes, nothing happened
    await expect(sheet.getByRole('menuitem', { name: 'Auf „Urlaub“ kopieren' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    expect(await kindsOn(page, OTHER)).toEqual([]);
    // by keys: Umschalt+F10 on the chosen card (the right click chose it), the row, Enter
    await page.keyboard.press('Shift+F10');
    await cardMenu(page).getByRole('menuitem', { name: COPY }).focus();
    await page.keyboard.press('Enter');
    await expect(sheet.getByRole('menuitem', { name: 'Auf „Urlaub“ kopieren' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => kindsOn(page, OTHER)).toEqual(['document']);
    // it lies there now: the row says so, a press lays nothing down again
    await (await menuByRightClick(page, ids.document)).getByRole('menuitem', { name: MOVE }).click();
    const row = sheetOf(page, 'move').getByRole('menuitem', { name: 'Urlaub – liegt schon dort' });
    await expect(row.getByText('liegt schon dort')).toBeVisible();
    await row.click();
    await expect(toast(page)).toContainText('Liegt schon auf „Urlaub“');
    await expect(cardOf(page, ids.document)).toBeVisible();
    expect(await kindsOn(page, OTHER)).toEqual(['document']);
  });

  test('mit nur einer Pinnwand: das Blatt sagt, was fehlt', async ({ page }) => {
    const ids = await start(page, { only: true });
    await (await menuByRightClick(page, ids.note)).getByRole('menuitem', { name: MOVE }).click();
    const sheet = sheetOf(page, 'move');
    await expect(sheet.getByRole('menuitem')).toHaveCount(1);
    await expect(sheet.getByRole('menuitem')).toBeDisabled();
    await expectLesbar(sheet.getByText('Es gibt nur diese Pinnwand. Lege zuerst eine weitere an.'), { name: 'Hinweis' });
    await sheet.getByRole('button', { name: 'Schließen' }).click();
    await expect(sheet).toHaveCount(0);
  });

  test('„Alle auswählen“: Rechtsklick auf freie Fläche und Menü „Ansicht“, mit der Taste daneben; danach wirkt die Auswahl wie mit Strg+A', async ({ page }) => {
    await start(page);
    const free = await freePoint(page);
    await page.mouse.click(free.x, free.y, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Pinnwand: Allgemein' });
    await expect(menu).toBeVisible();
    const row = menu.getByRole('menuitem', { name: 'Alle auswählen' });
    await expect(row.getByText('Strg+A')).toBeVisible();
    await row.click();
    await expect(menu).toHaveCount(0);
    await expect.poll(() => chosen(page)).toBe(4);
    await page.keyboard.press('Escape');
    await expect.poll(() => chosen(page)).toBe(0);
    const view = await ansichtMenue(page);
    await view.getByRole('menuitem', { name: 'Alle auswählen' }).click();
    await expect.poll(() => chosen(page)).toBe(4);
    // as with Strg+A: the keys act on the choice, not on the head bar's button the menu opened from – Entf takes all of them off
    await expect(page.locator(`${SCENE} [data-canvascard]:focus`)).toHaveCount(1);
    await page.keyboard.press('Delete');
    await expect.poll(() => kindsOn(page, HOME)).toEqual([]);
    await page.keyboard.press('Control+z');
    await expect.poll(() => kindsOn(page, HOME)).toEqual(['document', 'image', 'item', 'note']);
    // in the tool „Pfeil“ a right click on free space opens nothing
    await page.keyboard.press('p');
    await page.mouse.click(free.x, free.y, { button: 'right' });
    await expect(menu).toHaveCount(0);
  });

  // Sammelrunde Los 1.0.2-D (R14-PT-B2): P pressed while the cards have only just come back replaced their gestures too early –
  // „No handler for tag“ in the console (the fixture fails the case), and the card could not be dragged any more
  for (const run of [1, 2, 3]) {
    test(`alle Karten gelöscht, zurückgenommen und sofort P: kein Fehler, danach lässt sich die Karte ziehen (${run})`, async ({ page }) => {
      const ids = await start(page);
      const free = await freePoint(page);
      await page.mouse.click(free.x, free.y);
      await page.keyboard.press('Control+a');
      await expect.poll(() => chosen(page)).toBe(4);
      // the tool as soon as the first card is back: in the same task, before any frame
      await page.evaluate((scene) => {
        const seen = new MutationObserver(() => {
          if (!document.querySelector(`${scene} [data-canvascard]`)) return;
          seen.disconnect();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true, cancelable: true }));
        });
        (window as unknown as { __watchCards: () => void }).__watchCards = () => seen.observe(document.body, { childList: true, subtree: true });
      }, SCENE);
      await page.keyboard.press('Delete');
      await expect(page.locator(`${SCENE} [data-canvascard]`)).toHaveCount(0);
      await page.evaluate(() => (window as unknown as { __watchCards: () => void }).__watchCards());
      await page.keyboard.press('Control+z');
      await expect(cardOf(page, ids.note)).toBeVisible();
      await expect(page.locator(`${SCENE} [data-canvasisland="tools"]`).getByRole('button', { name: /^Pfeil/ }), 'the tool is „Pfeil“').toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('v');
      const before = await boxOf(cardOf(page, ids.note));
      const from = await pointOn(page, ids.note);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 60, from.y + 90, { steps: 8 });
      await page.mouse.up();
      await expect.poll(async () => (await boxOf(cardOf(page, ids.note))).y, { message: 'dragged' }).toBeGreaterThan(before.y + 40);
    });
  }

  // Sammelrunde Los 1.0.2-D (R14-PT-B3): the side button of a pen is a right click
  test('Seitentaste eines Stifts: das Menü der Karte und das der freien Fläche am Zeiger', async ({ page }) => {
    const ids = await start(page);
    const cdp = await page.context().newCDPSession(page);
    const side = async (p: Point) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y, pointerType: 'pen' });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'right', buttons: 2, clickCount: 1, pointerType: 'pen' });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'right', buttons: 0, clickCount: 1, pointerType: 'pen' });
    };
    await side(await pointOn(page, ids.note));
    await expect(cardMenu(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cardMenu(page)).toHaveCount(0);
    await side(await freePoint(page));
    await expect(page.getByRole('menu', { name: 'Pinnwand: Allgemein' })).toBeVisible();
  });
});

for (const device of [
  { name: 'iPad 820', tag: '@ipad', form: 'one', zoom: 1 },
  { name: 'Handy 390', tag: '@mobile', form: 'bottom', zoom: 0.5 },
] as const) {
  test.describe(`Karten auf eine andere Pinnwand · ${device.name}`, { tag: [device.tag, '@pinnwand', '@menue'] }, () => {
    test('jede Kartenart: Halten und Loslassen öffnet das Menü, beide Zeilen lesbar und 44 px; verschieben und zurück', async ({ page }) => {
      const ids = await start(page, { zoom: device.zoom });
      for (const kind of KINDS) {
        const rest = await boxOf(cardOf(page, ids[kind]));
        const menu = await menuByHold(page, ids[kind]);
        for (const name of [COPY, MOVE]) {
          const row = menu.getByRole('menuitem', { name });
          await row.scrollIntoViewIfNeeded();
          await expectTouchZiel(row, 44, { name: `${kind}: ${name}` });
          await expectLesbar(row.getByText(name, { exact: true }), { name: `${kind}: ${name}` });
        }
        // the card stays at its place, nothing was chosen, no page opened (E1)
        const off = async () => {
          const b = await boxOf(cardOf(page, ids[kind]));
          return Math.max(Math.abs(b.x - rest.x), Math.abs(b.y - rest.y));
        };
        await expect.poll(off, { message: `${kind}: an seinem Platz` }).toBeLessThanOrEqual(1);
        expect(await chosen(page)).toBe(0);
        expect(new URL(page.url()).pathname).toBe('/pinnwand');
        await menu.getByRole('menuitem', { name: MOVE }).tap();
        const sheet = sheetOf(page, 'move');
        await expect(sheet).toHaveAttribute('data-transfersheet', device.form);
        await expectLesbar(sheet.getByText('Auf Pinnwand verschieben', { exact: true }), { name: 'Überschrift des Blatts' });
        for (const label of ['Allgemein – hier', 'Auf „Urlaub“ verschieben']) await expectTouchZiel(sheet.getByRole('menuitem', { name: label }), 44, { name: label });
        for (const label of ['Allgemein', 'hier', 'Urlaub']) await expectLesbar(sheet.getByText(label, { exact: true }), { name: label });
        await expectTouchZiel(sheet.getByRole('button', { name: 'Schließen' }), 44, { name: 'Schließen' });
        if (device.form === 'bottom') {
          const b = await boxOf(sheet);
          const vp = page.viewportSize()!;
          expect([Math.round(b.x), Math.round(b.width), Math.round(b.y + b.height)], 'von unten über die ganze Breite').toEqual([0, vp.width, vp.height]);
        }
        await sheet.getByRole('menuitem', { name: 'Auf „Urlaub“ verschieben' }).tap();
        await expect(sheet).toHaveCount(0);
        await expect(toast(page)).toContainText('Karte auf „Urlaub“ verschoben');
        await expect.poll(() => kindsOn(page, OTHER), { message: `${kind}: auf „Urlaub“` }).toEqual([kind]);
        await expect(cardOf(page, ids[kind])).toHaveCount(0);
        await undoByToast(page, true);
        await expect(cardOf(page, ids[kind])).toBeVisible();
        await expect.poll(() => kindsOn(page, OTHER), { message: `${kind}: wieder zurück` }).toEqual([]);
      }
    });

    test('„Alle auswählen“ durch Halten auf freie Fläche; Halten auf eine gewählte Karte: kopieren für alle; „Öffnen“ zeigt die andere Pinnwand', async ({ page }) => {
      const ids = await start(page, { zoom: device.zoom });
      const menu = page.getByRole('menu', { name: 'Pinnwand: Allgemein' });
      await holdAt(page, await freePoint(page), () => expect(menu, 'das Menü der freien Fläche').toBeVisible());
      const row = menu.getByRole('menuitem', { name: 'Alle auswählen' });
      await expectTouchZiel(row, 44, { name: 'Alle auswählen' });
      await expectLesbar(row.getByText('Alle auswählen', { exact: true }), { name: 'Alle auswählen' });
      await row.tap();
      await expect(menu).toHaveCount(0);
      await expect.poll(() => chosen(page), { message: 'alle gewählt' }).toBe(4);
      expect(new URL(page.url()).pathname, 'keine Seite geöffnet').toBe('/pinnwand');
      const all = await menuByHold(page, ids.note);
      await expect(all).toContainText('4 Karten');
      await transfer(page, all, 'copy', true);
      await expect(toast(page)).toContainText('4 Karten auf „Urlaub“ kopiert');
      await expect.poll(() => kindsOn(page, OTHER)).toEqual(['document', 'image', 'item', 'note']);
      await expect.poll(() => chosen(page), { message: 'die Auswahl bleibt' }).toBe(4);
      await toast(page).getByRole('button', { name: 'Öffnen' }).tap();
      await expect(page.locator(`${SCENE} [data-canvascard^="${OTHER}~"]`).first()).toBeVisible();
      expect(new URL(page.url()).pathname, '„Öffnen“ zeigt die Pinnwand, keine Seite').toBe('/pinnwand');
    });

    test('„Alle auswählen“ im Menü „Ansicht“; Halten und Ziehen verschiebt wie vorher ohne Menü; ein Tipp auf freie Fläche hebt die Auswahl auf', async ({ page }) => {
      const ids = await start(page, { zoom: device.zoom });
      const view = await ansichtMenue(page);
      const row = view.getByRole('menuitem', { name: 'Alle auswählen' });
      await expectTouchZiel(row, 44, { name: 'Ansicht › Alle auswählen' });
      await expectLesbar(row.getByText('Alle auswählen', { exact: true }), { name: 'Ansicht › Alle auswählen' });
      await row.tap();
      await expect.poll(() => chosen(page)).toBe(4);
      const free = await freePoint(page);
      await page.touchscreen.tap(free.x, free.y);
      await expect.poll(() => chosen(page)).toBe(0);
      const before = (await onCanvas(page, HOME)).find((c) => c.kind === 'image')!;
      const from = await pointOn(page, ids.image);
      const cdpMoved = { x: from.x - 40, y: from.y + 60 };
      await touchDragLifted(page, from, cdpMoved);
      await expect.poll(async () => (await onCanvas(page, HOME)).find((c) => c.kind === 'image')!.y, { message: 'gezogen' }).not.toBe(before.y);
      await expect(page.getByRole('menu')).toHaveCount(0);
      // a swipe over free space moves the view and opens nothing
      await touchDrag(page, free, { x: free.x, y: free.y - 60 });
      await expect(page.getByRole('menu')).toHaveCount(0);
    });
  });
}

test.describe('Karten auf eine andere Pinnwand · Halten am iPad nach einem Tipp', { tag: ['@ipad', '@pinnwand', '@menue'] }, () => {
  test('eine angetippte Element-Karte: Halten öffnet ihr Menü; in „Mehrere auswählen“ öffnet nur eine gewählte Karte das Menü der Auswahl; im Werkzeug „Pfeil“ öffnet Halten nichts', async ({ page }) => {
    const ids = await start(page);
    const p = await pointOn(page, ids.item);
    await page.touchscreen.tap(p.x, p.y);
    await expect(cardOf(page, ids.item)).toHaveAttribute('data-chosen', '1');
    const menu = await menuByHold(page, ids.item);
    await expect(menu.getByRole('menuitem', { name: MOVE })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cardMenu(page)).toHaveCount(0);
    // the mode „Mehrere auswählen“: two cards tapped
    await ansichtMenue(page, 'Mehrere auswählen');
    for (const id of [ids.note, ids.document]) {
      const at = await pointOn(page, id);
      await page.touchscreen.tap(at.x, at.y);
    }
    await expect.poll(() => chosen(page)).toBe(3);
    await holdAt(page, await pointOn(page, ids.image), () => lifted(page));
    await page.waitForTimeout(400);
    await expect(cardMenu(page), 'nicht gewählt: die Auswahl bleibt, kein Menü').toHaveCount(0);
    expect(await chosen(page)).toBe(3);
    await expect(await menuByHold(page, ids.note)).toContainText('3 Karten');
    await page.keyboard.press('Escape');
    // the tool „Pfeil“: a hold on free space opens no menu
    const free = await freePoint(page);
    await page.locator(`${SCENE} [data-canvasisland="tools"]`).getByRole('button', { name: /^Pfeil/ }).tap();
    await holdAt(page, free, () => page.waitForTimeout(900));
    await expect(page.getByRole('menu')).toHaveCount(0);
  });

  test('beim Schreiben in einer Notiz öffnet Halten auf freie Fläche nichts', async ({ page }) => {
    const ids = await start(page);
    const p = await pointOn(page, ids.note);
    await page.touchscreen.tap(p.x, p.y);
    await expect(cardOf(page, ids.note)).toHaveAttribute('data-chosen', '1');
    await page.waitForTimeout(700); // past the double-tap window
    await page.touchscreen.tap(p.x, p.y);
    await expect(cardOf(page, ids.note).locator('[contenteditable="true"], textarea').first()).toBeVisible();
    await holdAt(page, await freePoint(page), () => page.waitForTimeout(900));
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});

test.describe('Karten auf eine andere Pinnwand · Seite der Karte am Handy',{ tag: ['@mobile', '@pinnwand', '@menue'] }, () => {
  test('aus dem „⋯“ der Seite: verschieben, „Öffnen“ führt auf die andere Pinnwand mit der Karte; zurück mit ↶', async ({ page }) => {
    const ids = await start(page, { zoom: 0.5 });
    const p = await pointOn(page, ids.document);
    await page.touchscreen.tap(p.x, p.y);
    await expect(page).toHaveURL(/\/doc\//);
    await page.waitForTimeout(500); // the route's opening window (D12)
    await page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first().tap();
    await transfer(page, cardMenu(page), 'move', true);
    await expect.poll(() => kindsOn(page, OTHER)).toEqual(['document']);
    await toast(page).getByRole('button', { name: 'Öffnen' }).tap();
    await expect(page).toHaveURL(/\/pinnwand/);
    const there = page.locator(`${SCENE} [data-canvascard^="${OTHER}~"]`);
    await expect(there).toBeVisible();
    await expect(there).toHaveAttribute('data-chosen', '1');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await page.getByRole('button', { name: /^Rückgängig/ }).filter({ visible: true }).first().tap();
    await expect.poll(() => kindsOn(page, OTHER)).toEqual([]);
    await expect.poll(() => kindsOn(page, HOME)).toEqual(['document', 'image', 'item', 'note']);
  });

  // Sammelrunde Los 1.0.2-D (R14-PT-B4): the page goes with its card, for every kind and both ways (before: only the picture's page)
  for (const way of ['verschieben', 'entfernen'] as const) {
    test(`jede Kartenart: nach „${way}“ aus dem „⋯“ der Seite ist die Pinnwand wieder da, genau ein Schritt zurück`, async ({ page }) => {
      const ids = await start(page, { zoom: 0.5 });
      for (const kind of KINDS) {
        const p = await pointOn(page, ids[kind]);
        await page.touchscreen.tap(p.x, p.y);
        await expect(page, kind).not.toHaveURL(/\/pinnwand/);
        await page.waitForTimeout(500); // the route's opening window (D12)
        await page.getByRole('button', { name: 'Kartenmenü' }).filter({ visible: true }).first().tap();
        if (way === 'verschieben') await transfer(page, cardMenu(page), 'move', true);
        else {
          const row = cardMenu(page).getByRole('menuitem', { name: 'Von der Pinnwand entfernen' });
          await row.scrollIntoViewIfNeeded();
          await row.tap();
        }
        await expect(page, `${kind}: back on the pinboard`).toHaveURL(/\/pinnwand/);
        await expect.poll(() => kindsOn(page, HOME)).toEqual(['document', 'image', 'item', 'note'].filter((k) => k !== kind));
        await undoByToast(page, true);
        await expect(cardOf(page, ids[kind]), `${kind}: undone`).toBeVisible();
        await expect(page).toHaveURL(/\/pinnwand/);
        await page.waitForTimeout(900); // past the toast's change and the double-tap window
      }
    });
  }

  // Sammelrunde Los 1.0.2-D (R14-PT-B6): the card shown on a full pinboard stood partly under the toolbar at the bottom
  test('„Öffnen“ auf eine volle Pinnwand: die Karte steht ganz über der Werkzeugleiste', async ({ page }) => {
    const at = Date.now() - 60_000;
    const there = Array.from({ length: 36 }, (_, n) => ({ id: `${OTHER}~doc~n${n}`, canvasId: OTHER, kind: 'note', refId: `n${n}`, x: (n % 6) * 260, y: Math.floor(n / 6) * 180, width: 240, height: 160, collapsed: false, createdAt: at, updatedAt: at, z: `a${n}` }));
    const ids = await start(page, { zoom: 0.5, there });
    for (const kind of ['image', 'document'] as const) {
      const menu = await menuByHold(page, ids[kind]);
      await transfer(page, menu, 'copy', true);
    }
    await toast(page).getByRole('button', { name: 'Öffnen' }).tap();
    const card = page.locator(`${SCENE} [data-canvascard^="${OTHER}~"][data-chosen="1"]`);
    await expect(card).toHaveCount(1);
    const tools = page.locator(`${SCENE} [data-canvasisland="tools"]`);
    const gap = async () => (await boxOf(tools)).y - ((await boxOf(card)).y + (await boxOf(card)).height);
    await expect.poll(gap, { message: 'the card ends above the toolbar' }).toBeGreaterThanOrEqual(0);
    const b = await boxOf(card);
    expect(b.x, 'inside the window').toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  });
});

/** Holds the card until it lifts, then drags it. */
async function touchDragLifted(page: Page, from: Point, to: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
    await lifted(page);
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}
