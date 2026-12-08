// r12c/p17c (Auftrag runde12-los-c, Paket 17c; Robin N001 „zwischen den aufgaben verteilt oder ausgewählt“, V160;
// KONZEPT-LEINWAND §4 „Zwischen den Ansichten“, §7 Stufe L3; Konzept §1 „dieselben Objekte, nie Kopien“): the pinboard connected
// with tasks and files.
// - „Auf Pinnwand legen …“ from the library row, the document chip in an item's details and the item menu: the user stays in their
//   view (rough criterion (c)); the toast „Auf „Allgemein“ gelegt“ offers „Anzeigen“ (to the pinboard, the card chosen and in
//   view) and „Rückgängig“; the same target again gives no second card (CARD_DUPLICATE, rough criterion (b)): „Liegt schon auf …“.
// - „Als Aufgabe anlegen …“ on a note card: a Kasterl on the board, the note its document, the card an item card at the same place –
//   one undo entry, also after a reload (rough criterion (a)).
// - The item card lives: its checkbox ticks the item on the board, „Öffnen“ goes to the board with the item chosen; deleting the
//   item on the board takes its card along, undo brings both.
// - Placeholders: „Entfernen“ and „Alle entfernen“, each undone.
// - The library row shows the pinboard symbol with the number of cards.
// Console errors fail every case (fixtures.ts).

import type { CDPSession, Locator, Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { boxOf, expect, gotoReady, onScreen, type Point, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const CANVAS = 'canvas-allgemein';
const cards = (page: Page): Locator => page.locator(`${SCENE} [data-canvascard]`);
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const toast = (page: Page): Locator => page.getByRole('alert');
const menuItem = (page: Page, name: string | RegExp): Locator => page.getByRole('menuitem', { name });
const overlay = (page: Page): Locator => page.locator('[data-overlay="details"][data-overlaystate="open"]');
const docCard = (docId: string) => `${CANVAS}~doc~${docId}`;
const itemCard = (itemId: string) => `${CANVAS}~item~${itemId}`;
const NOTE = (n: number) => docCard(`note-0${n}`);
const pathOf = (page: Page) => new URL(page.url()).pathname;
const paramOf = (page: Page, name: string) => new URL(page.url()).searchParams.get(name);

interface StoredCard {
  id: string;
  kind: string;
  refId: string;
  x: number;
  y: number;
  width: number;
  z: string;
}
interface StoredItem {
  id: string;
  title: string;
  columnId: string;
  week: string;
  doneAt?: number;
}
interface StoredDoc {
  id: string;
  title: string;
  kind: string;
  markdown: string;
}
interface StoredLink {
  itemId: string;
  documentId: string;
}

async function readStore<T>(page: Page, store: string): Promise<T[]> {
  return page.evaluate(
    (name) =>
      new Promise<T[]>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const all = db.transaction(name, 'readonly').objectStore(name).getAll();
          all.onsuccess = () => {
            resolve(all.result as T[]);
            db.close();
          };
          all.onerror = () => reject(all.error);
        };
      }),
    store,
  );
}
const storedCards = (page: Page) => readStore<StoredCard>(page, 'canvas_cards');
const storedCard = async (page: Page, id: string) => (await storedCards(page)).find((c) => c.id === id);
const storedItem = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);
const storedDoc = async (page: Page, id: string) => (await readStore<StoredDoc>(page, 'documents')).find((d) => d.id === id);

/** The surface's test hook (canvasProbe.ts, web): the choice. */
type CanvasHook = { ui(): { selected: string[]; editing?: { id: string; kind: string } } | null; camera(): { x: number; y: number; zoom: number } | null };
const ui = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.ui()!);

/** Opens „Editor & Dateien“ directly and waits for the library (gotoReady waits for a week label Dateien does not show). */
async function openLibrary(page: Page): Promise<void> {
  await page.goto('/dateien');
  await expect(page.locator(`${SCENE} [data-library]`)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Opens the pinboard directly and waits for its cards and fonts; then „Einpassen“ (the key 1). r12fs/fs10 (Anf. 5): the first
 * visit shows the start view – at 820 80 % at the top-left corner, where the item cards lie right of the screen; these cases are
 * laid out for every card in view (the start view itself: r12-fs-pinnwand.spec.ts).
 */
async function openCanvas(page: Page, least = 12): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(least);
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press('1');
  // the flight to the fit has ended: the camera stands still over two reads
  const zoomNow = () => page.evaluate(() => (window as unknown as { __appCanvas: CanvasHook }).__appCanvas.camera()?.zoom ?? 0);
  let last = -1;
  await expect
    .poll(async () => {
      const z = await zoomNow();
      const still = z === last;
      last = z;
      return still;
    }, { intervals: [250] })
    .toBe(true);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** A task of the current week (KW 41) that lies on no pinboard. */
async function taskOffCanvas(page: Page): Promise<StoredItem> {
  const [items, onCanvas] = await Promise.all([readStore<StoredItem>(page, 'items'), storedCards(page)]);
  const there = new Set(onCanvas.filter((c) => c.kind === 'item').map((c) => c.refId));
  const it = items.find((i) => i.week === '2026-W41' && !i.doneAt && !there.has(i.id));
  expect(it, 'a seed task of KW 41 off the pinboard').toBeDefined();
  return it!;
}

/** The card is fully inside the surface and beside the details panel (when one is open; r13-g7: left of it, the panel on the right). */
async function expectInView(page: Page, id: string): Promise<void> {
  await expect
    .poll(
      async () => {
        const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
        const c = await boxOf(card(page, id));
        const panel = page.locator(`${SCENE} [data-overlay="details"]`);
        const free = (await panel.count()) ? (await boxOf(panel.first())).x : s.x + s.width;
        return c.x >= s.x - 1 && c.y >= s.y - 1 && c.x + c.width <= Math.min(s.x + s.width, free) + 1 && c.y + c.height <= s.y + s.height + 1;
      },
      { message: `card ${id} in view beside the panel`, timeout: 10_000 },
    )
    .toBe(true);
}

// ── touch helpers (CDP) ──

async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: Point[]): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });
}
async function tapAt(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await touch(cdp, 'touchStart', [p]);
    await touch(cdp, 'touchEnd', []);
  } finally {
    await cdp.detach();
  }
}
/** A long press (700 ms) of a finger at `p` – the library row's menu. */
async function longPress(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await touch(cdp, 'touchStart', [p]);
    await page.waitForTimeout(700);
    await touch(cdp, 'touchEnd', []);
  } finally {
    await cdp.detach();
  }
}

/** Presses a control by mouse or finger. */
const press = (l: Locator, touchInput: boolean) => (touchInput ? l.tap() : l.click());

/** „Auf Pinnwand legen … › <pinboard>“ in the open menu. */
async function placeVia(page: Page, touchInput: boolean, pinboard = 'Allgemein'): Promise<void> {
  await press(menuItem(page, 'Auf Pinnwand legen …'), touchInput);
  await press(menuItem(page, new RegExp(`^(Auf „)?${pinboard}`)), touchInput);
}

// ── both widths: 1440 mouse and 820 touch ──

for (const [label, tag, touchInput] of [
  ['Maus 1440', '@desktop', false],
  ['iPad hoch 820', '@ipad', true],
] as const) {
  test.describe(`r12c/p17c: Verbinden, ${label}`, { tag: [tag, '@pinnwand', '@dokument', '@board', '@details'] }, () => {
    test('a document from Dateien onto the pinboard: the user stays in Dateien; the row shows the symbol; again: no second card; „Anzeigen“ switches with the card chosen; undo chain', async ({ page }) => {
      await openLibrary(page);
      const row = page.locator(`${SCENE} [data-docrow="lib-4"]`);
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeVisible();
      await expect(row.locator('[data-doccards]')).toHaveCount(0);
      const rowHeight = (await boxOf(row)).height;
      const openRowMenu = async () => {
        if (touchInput) await longPress(page, { x: (await boxOf(row)).x + 60, y: (await boxOf(row)).y + 20 });
        else await row.click({ button: 'right', position: { x: 60, y: 20 } });
        await expect(page.getByRole('menu', { name: /^Dokument:/ })).toBeVisible();
      };
      await openRowMenu();
      await placeVia(page, touchInput);
      // (c) the user stays in Dateien
      await expect(toast(page)).toContainText('Auf „Allgemein“ gelegt');
      expect(pathOf(page)).toBe('/dateien');
      await expect.poll(() => storedCard(page, docCard('lib-4'))).toMatchObject({ kind: 'document', refId: 'lib-4' });
      await expect(row.locator('[data-doccards="1"]')).toBeVisible();
      // r14-ze (ME18): the pinboard's symbol B at 14 px (before 12); the row keeps its height
      const mark = await boxOf(row.locator('[data-doccards="1"] svg').first());
      expect([mark.width, mark.height], 'Pinnwand-Symbol 14 px').toEqual([14, 14]);
      expect((await boxOf(row)).height, 'Zeilenhöhe unverändert').toBe(rowHeight);
      const count = (await storedCards(page)).length;
      // (b) again: no second card, the toast says where it lies
      await openRowMenu();
      await expect(menuItem(page, /liegt schon dort/)).toHaveCount(0); // the submenu is not open yet
      await press(menuItem(page, 'Auf Pinnwand legen …'), touchInput);
      // Sammelrunde Los 1.0.2-D (R14-PT-B5, L-78: before „liegt schon da“): one form, LIES_THERE
      await expect(page.getByRole('menuitem', { name: 'Allgemein – liegt schon dort' })).toBeVisible();
      await press(page.getByRole('menuitem', { name: 'Allgemein – liegt schon dort' }), touchInput);
      await expect(toast(page)).toContainText('Liegt schon auf „Allgemein“');
      expect((await storedCards(page)).length).toBe(count);
      expect(pathOf(page)).toBe('/dateien');
      // „Anzeigen“: to the pinboard, the card chosen (?card=, the panel) and in view beside the panel
      const show = toast(page).getByRole('button', { name: 'Anzeigen' });
      expect((await boxOf(show)).height).toBeGreaterThanOrEqual(43.5);
      await press(show, touchInput);
      await expect.poll(() => pathOf(page)).toBe('/pinnwand');
      await expect.poll(() => paramOf(page, 'card')).toBe(docCard('lib-4'));
      await expect.poll(async () => (await ui(page)).selected).toEqual([docCard('lib-4')]);
      await expect(overlay(page)).toBeVisible();
      await expectInView(page, docCard('lib-4'));
      // undo chain: the placement happened in Dateien – undo switches there and takes the card off; redo puts it back
      const undoButton = page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });
      // r13-gk3: the view's name (Robin N187); since r14-ze „Markdown“ (N315)
      await expect(undoButton).toHaveAccessibleName(/\(Markdown\)$/);
      await press(undoButton, touchInput);
      await expect.poll(() => pathOf(page)).toBe('/dateien');
      await expect.poll(() => storedCard(page, docCard('lib-4'))).toBeUndefined();
      await expect(page.locator(`${SCENE} [data-docrow="lib-4"] [data-doccards]`)).toHaveCount(0);
      if (!touchInput) {
        await page.keyboard.press('Control+y');
        await expect.poll(() => storedCard(page, docCard('lib-4'))).toBeDefined();
      }
    });

    // r12fs/fs8 (Robin N056 point 11, FS-E12): the details' „⋯“ is gone – „Auf Pinnwand …“ under „Aktionen“ lays the task on the one
    // pinboard at once; the bin asks before it deletes
    test('a task from the board onto the pinboard (details „Auf Pinnwand legen …“): the user stays on the board; undo in the toast; deleting the task takes its card, undo brings both', async ({ page }) => {
      await gotoReady(page, '/');
      const task = await taskOffCanvas(page);
      await gotoReady(page, `/?item=${task.id}`);
      const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
      await expect(details).toBeVisible();
      // r14-gf17 (K16): the chip's name is the menu's
      const pin = details.getByRole('button', { name: 'Auf Pinnwand legen …' });
      await press(pin, touchInput);
      await expect(toast(page)).toContainText('Auf „Allgemein“ gelegt');
      expect(pathOf(page)).toBe('/');
      await expect.poll(() => storedCard(page, itemCard(task.id))).toMatchObject({ kind: 'item', refId: task.id });
      // undo in the toast takes it off again, the task stays
      await press(toast(page).getByRole('button', { name: 'Rückgängig' }), touchInput);
      await expect.poll(() => storedCard(page, itemCard(task.id))).toBeUndefined();
      expect(await storedItem(page, task.id)).toBeDefined();
      // again onto the pinboard, then delete the task: its card goes with it, one undo brings both
      await press(pin, touchInput);
      await expect.poll(() => storedCard(page, itemCard(task.id))).toBeDefined();
      // r14-ru (E30; Robin N237, L-78): the bin deletes at once (überholt: its question „Die Karte auf 1 Pinnwand geht mit.“)
      await press(details.getByRole('button', { name: 'Element löschen' }), touchInput);
      await expect.poll(() => storedItem(page, task.id)).toBeUndefined();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      await expect.poll(() => storedCard(page, itemCard(task.id))).toBeUndefined();
      await press(toast(page).getByRole('button', { name: 'Rückgängig' }), touchInput);
      await expect.poll(() => storedItem(page, task.id)).toBeDefined();
      await expect.poll(() => storedCard(page, itemCard(task.id))).toBeDefined();
    });

    test('a note as a task: a Kasterl on the board, the card an item card at the same place; its checkbox ticks the task on the board; undo chain', async ({ page }) => {
      await openCanvas(page);
      const before = (await storedCard(page, NOTE(1)))!;
      const noteDoc = (await storedDoc(page, 'note-01'))!;
      const firstLine = noteDoc.markdown.split('\n').map((l) => l.replace(/^[#>*\-\s[\]x]+/, '').trim()).find(Boolean)!;
      // the card's menu: right click at the mouse, its „⋯“ at the touch
      if (touchInput) {
        const b = await boxOf(card(page, NOTE(1)));
        await tapAt(page, { x: b.x + 30, y: b.y + 20 });
        const more = page.locator(`${SCENE} [data-cardmenu="${NOTE(1)}"]`).getByRole('button');
        await expect(more).toBeVisible();
        await page.waitForTimeout(400); // the panel's opening window (a press beside it counts as the rest of the tap)
        await more.tap();
      } else await card(page, NOTE(1)).click({ button: 'right', position: { x: 30, y: 20 } });
      await press(menuItem(page, 'Als Aufgabe anlegen …'), touchInput);
      await press(menuItem(page, /^Sport, KW 41$/), touchInput);
      await expect(toast(page)).toContainText('Als Aufgabe angelegt · Sport, KW 41');
      // the card: an item card at the same place; the note is the task's document
      await expect.poll(() => storedCard(page, NOTE(1))).toBeUndefined();
      const made = (await storedCards(page)).find((c) => c.kind === 'item' && c.x === before.x && c.y === before.y)!;
      expect(made, 'an item card at the note card’s place').toBeDefined();
      expect(made.z).toBe(before.z);
      const task = (await storedItem(page, made.refId))!;
      expect(task).toMatchObject({ title: firstLine, week: '2026-W41' });
      await expect.poll(async () => (await storedDoc(page, 'note-01'))?.kind).toBe('document');
      expect((await readStore<StoredLink>(page, 'item_documents')).some((l) => l.itemId === task.id && l.documentId === 'note-01')).toBe(true);
      await expect.poll(async () => (await ui(page)).selected).toEqual([made.id]);
      // its checkbox ticks the task
      const box = page.locator(`${SCENE} [data-checkfor="${task.id}"]`);
      await expect(box).toBeVisible();
      await press(box, touchInput);
      await expect.poll(async () => (await storedItem(page, task.id))?.doneAt).toBeDefined();
      // on the board: the Kasterl, ticked
      await ansicht(page, 'Wochenboard');
      await expect.poll(() => pathOf(page)).toBe('/');
      const kasterl = page.locator(`${SCENE} [data-itemid="${task.id}"]`).first();
      await expect(kasterl).toBeAttached();
      await expect(page.locator(`${SCENE} [data-checkfor="${task.id}"]`).first()).toHaveAttribute('aria-checked', 'true');
      // undo chain from the board: the tick (pinboard), then the conversion – both switch to the pinboard first
      const undoButton = page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });
      await press(undoButton, touchInput);
      await expect.poll(() => pathOf(page)).toBe('/pinnwand');
      await expect.poll(async () => (await storedItem(page, task.id))?.doneAt).toBeUndefined();
      await press(page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ }), touchInput);
      await expect.poll(() => storedCard(page, NOTE(1))).toMatchObject({ kind: 'note', x: before.x, y: before.y });
      await expect.poll(() => storedItem(page, task.id)).toBeUndefined();
      expect((await storedDoc(page, 'note-01'))?.kind).toBe('note');
    });
  });
}

// ── 1440 only: after a reload (keys, not the input) ──

test.describe('r12c/p17c: Verbinden, Maus 1440 (Neuladen)', { tag: ['@desktop', '@pinnwand', '@board'] }, () => {
  test('„Als Aufgabe anlegen …“ is undone after a reload in one step', async ({ page }) => {
    await openCanvas(page);
    const before = (await storedCard(page, NOTE(2)))!;
    await card(page, NOTE(2)).click({ button: 'right', position: { x: 30, y: 20 } });
    await menuItem(page, 'Als Aufgabe anlegen …').click();
    await menuItem(page, /^Medizin, KW 41$/).click();
    await expect.poll(() => storedCard(page, NOTE(2))).toBeUndefined();
    const made = (await storedCards(page)).find((c) => c.kind === 'item' && c.x === before.x && c.y === before.y)!;
    await page.reload();
    await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBe(12);
    await expect(card(page, made.id)).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect.poll(() => storedCard(page, NOTE(2))).toMatchObject({ kind: 'note', x: before.x, y: before.y });
    await expect.poll(() => storedItem(page, made.refId)).toBeUndefined();
    expect(await storedCard(page, made.id)).toBeUndefined();
    expect((await storedDoc(page, 'note-02'))?.kind).toBe('note');
    expect((await readStore<StoredLink>(page, 'item_documents')).some((l) => l.documentId === 'note-02' && l.itemId === made.refId)).toBe(false);
  });

});

/** Removes documents and tasks behind the store's back (as a sync would): their cards stay as placeholders after a reload. */
async function removeTargets(page: Page, docs: string[], items: string[]): Promise<void> {
  await page.evaluate(
    (a) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['documents', 'document_meta', 'items'], 'readwrite');
          for (const id of a.docs) {
            tx.objectStore('documents').delete(id);
            tx.objectStore('document_meta').delete(id);
          }
          for (const id of a.items) tx.objectStore('items').delete(id);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
    { docs, items },
  );
}

// ── both widths: „Öffnen“, the placeholders, the document chip (P17C-B1: requirement 5 „1440 und 820“) ──

for (const [label, tag, touchInput] of [
  ['Maus 1440', '@desktop', false],
  ['iPad hoch 820', '@ipad', true],
] as const) {
  test.describe(`r12c/p17c: Öffnen, Platzhalter, Dokument-Chip, ${label}`, { tag: [tag, '@pinnwand', '@board', '@details'] }, () => {
    const undoButton = (page: Page) => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });
    /** Strg+Z at the mouse, the bar's „Rückgängig“ at the touch. */
    const undo = (page: Page) => (touchInput ? undoButton(page).tap() : page.keyboard.press('Control+z'));

    test('„Öffnen“ of an item card goes to the board with the task chosen; its title on the card follows a rename there', async ({ page }) => {
      await openCanvas(page);
      const item = (await storedCards(page)).find((c) => c.kind === 'item')!;
      const doneBefore = (await storedItem(page, item.refId))?.doneAt;
      // the card's menu: right click at the mouse, its „⋯“ at the touch – a tap chooses the card (from 40 % with the caret in its
      // title, 17b requirement 6; the „⋯“ shows all the same, P17C-B1)
      if (touchInput) {
        const title = await boxOf(card(page, item.id).locator('[data-cardtitle]').first());
        await tapAt(page, { x: title.x + 8, y: title.y + title.height / 2 });
        await expect.poll(async () => (await ui(page)).selected).toEqual([item.id]);
        const more = page.locator(`${SCENE} [data-cardmenu="${item.id}"]`).getByRole('button');
        await expect(more).toBeVisible();
        const m = await boxOf(more);
        expect(Math.min(m.width, m.height), '„⋯“ ≥ 44 px at touch').toBeGreaterThanOrEqual(43.5);
        await page.waitForTimeout(400); // the panel's opening window (a press beside it counts as the rest of the tap)
        await more.tap();
      } else {
        // a click puts the caret into the title in the card (17b requirement 6) – its „⋯“ stays (P17C-B1); the right click too
        await card(page, item.id).locator('[data-cardtitle]').first().click();
        await expect.poll(async () => (await ui(page)).editing).toMatchObject({ id: item.id, kind: 'title' });
        await expect(page.locator(`${SCENE} [data-cardmenu="${item.id}"]`).getByRole('button')).toBeVisible();
        await page.keyboard.press('Escape');
        await card(page, item.id).click({ button: 'right', position: { x: 12, y: 12 } });
      }
      await press(menuItem(page, 'Öffnen'), touchInput);
      await expect.poll(() => pathOf(page)).toBe('/');
      expect((await storedItem(page, item.refId))?.doneAt, 'the tap ticked nothing').toBe(doneBefore);
      await expect.poll(() => paramOf(page, 'item')).toBe(item.refId);
      const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
      await expect(details).toBeVisible();
      await press(details.locator('[aria-label^="Titel ändern"]'), touchInput);
      const title = details.locator('textarea[aria-label="Titel"]');
      await title.fill('Umbenannt im Board');
      await title.press('Enter');
      await expect.poll(async () => (await storedItem(page, item.refId))?.title).toBe('Umbenannt im Board');
      await ansicht(page, 'Pinnwand');
      await expect(card(page, item.id)).toContainText('Umbenannt im Board');
    });

    test('r12fs/fs7: the item card’s checkbox stands at the right in the vertical middle of the card (±1 px), like the Kasterl', async ({ page }) => {
      await openCanvas(page);
      const items = (await storedCards(page)).filter((c) => c.kind === 'item');
      let measured = 0;
      for (const it of items) {
        const box = page.locator(`${SCENE} [data-checkfor="${it.refId}"]`);
        // a collapsed card shows its title row only, without a checkbox
        if ((await box.count()) !== 1) continue;
        const c = await card(page, it.id).boundingBox();
        if (!c || c.width === 0 || c.y < 60 || c.y + c.height > (page.viewportSize()?.height ?? 0)) continue;
        const face = await box.evaluate((el) => {
          const ring = [...el.querySelectorAll<HTMLElement>('div')].find((d) => parseFloat(getComputedStyle(d).borderTopWidth) > 0)!;
          const r = ring.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        });
        expect(Math.abs(face.y - (c.y + c.height / 2)), `${it.id} (${c.height.toFixed(0)} px): middle ±1`).toBeLessThanOrEqual(1);
        expect(face.x, `${it.id}: at the right`).toBeGreaterThan(c.x + c.width / 2);
        measured++;
      }
      expect(measured, 'item cards with a checkbox in view').toBeGreaterThan(0);
    });

    test('placeholders of a document card and an item card: „Entfernen“ and „Alle entfernen“, each undone', async ({ page }) => {
      await openCanvas(page);
      // a task without a document (nothing else points at it) and a document, both removed as a sync would
      const linked = new Set((await readStore<StoredLink>(page, 'item_documents')).map((l) => l.itemId));
      const itemOne = (await storedCards(page)).find((c) => c.kind === 'item' && !linked.has(c.refId));
      expect(itemOne, 'an item card whose task carries no document').toBeDefined();
      await removeTargets(page, ['lib-2'], [itemOne!.refId]);
      await page.reload();
      await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBe(12);
      const orphan = (id: string) => page.locator(`${SCENE} [data-canvascard="${id}"] [data-cardorphan]`);
      // „Entfernen“ beside the card's gesture area (CanvasCardControls): inside the face a finger's tap was the card's (P17C-B1)
      const remove = (id: string) => page.locator(`${SCENE} [data-cardcontrols="${id}"]`).getByRole('button', { name: 'Karte ohne Ziel entfernen' });
      await expect(orphan(docCard('lib-2'))).toContainText('Ziel gelöscht');
      await expect(orphan(itemOne!.id)).toContainText('Ziel gelöscht');
      // P17C-F2: „Entfernen“ is 44 px at touch (28 with a mouse) where the card leaves room below its middle, else as high as the
      // card allows – and never reaches beyond its own card (at 820 and 46 % it reached into the card under it)
      for (const id of [itemOne!.id, docCard('lib-2')]) {
        const c = await boxOf(card(page, id));
        const t = await boxOf(remove(id));
        console.log(`Platzhalter ${label} ${id}: „Entfernen“ ${t.width.toFixed(1)} × ${t.height.toFixed(1)} px auf einer Karte ${c.width.toFixed(1)} × ${c.height.toFixed(1)} px`);
        const want = touchInput ? 44 : 28;
        expect(t.height, '„Entfernen“: the full target where the card has room, else the card’s height less 2 px').toBeGreaterThanOrEqual(Math.min(want, c.height - 2) - 0.5);
        expect(t.x >= c.x - 0.5 && t.y >= c.y - 0.5 && t.x + t.width <= c.x + c.width + 0.5 && t.y + t.height <= c.y + c.height + 0.5, `„Entfernen“ inside its card (${id})`).toBe(true);
        // a press just below the card never reaches the button
        const below = await remove(id).evaluate((el, p) => {
          const at = document.elementFromPoint(p.x, p.y);
          return !!at && el.contains(at);
        }, { x: t.x + t.width / 2, y: c.y + c.height + 2 });
        expect(below, `a press 2 px below the card does not press its „Entfernen“ (${id})`).toBe(false);
      }
      if (process.env.APP_SHOTS) await page.screenshot({ path: `${process.env.APP_SHOTS}/platzhalter-${touchInput ? 820 : 1440}.png` });
      // „Entfernen“ on the item card (requirement 3), then on the document card – each undone
      for (const id of [itemOne!.id, docCard('lib-2')]) {
        await press(remove(id), touchInput);
        await expect.poll(() => storedCard(page, id)).toBeUndefined();
        await undo(page);
        await expect.poll(() => storedCard(page, id)).toBeDefined();
        await expect(orphan(id)).toBeVisible();
      }
      // „Alle entfernen“ in the pinboard's menu „Ansicht ▾“ takes both (r13-gk2, SPEZ §3.2: before in the pinboards' list), the
      // toast's „Rückgängig“ brings both
      await press(page.locator(`${SCENE} [role="toolbar"][aria-label="Kopfzeile"] [data-viewmenu]`), touchInput);
      await press(menuItem(page, '2 Karten ohne Ziel · Alle entfernen'), touchInput);
      await expect.poll(async () => (await storedCards(page)).length).toBe(10);
      await expect(toast(page).getByRole('button', { name: 'Rückgängig' })).toBeVisible();
      await press(toast(page).getByRole('button', { name: 'Rückgängig' }), touchInput);
      await expect.poll(async () => (await storedCards(page)).length).toBe(12);
      await expect(orphan(itemOne!.id)).toBeVisible();
    });

    test('a document chip in an item’s details: „Auf Pinnwand legen …“ keeps the details open on the board', async ({ page }) => {
      await gotoReady(page, '/');
      const links = await readStore<StoredLink>(page, 'item_documents');
      const link = links[0];
      expect(link, 'a seed task with a document').toBeDefined();
      await gotoReady(page, `/?item=${link.itemId}`);
      const details = page.locator('[data-panel="details"]').filter({ visible: true }).first();
      await expect(details.locator('[data-docchips="ready"]')).toBeVisible();
      const meta = (await storedDoc(page, link.documentId))!;
      const chip = details.locator(`[data-docchip="${link.documentId}"]`).first();
      // the chip's menu: right click at the mouse; at the touch the „⋯“ of the active chip (a tap makes it the active one)
      if (touchInput) {
        if ((await chip.getAttribute('data-active')) !== '1') await chip.tap();
        await expect(chip).toHaveAttribute('data-active', '1');
        await details.getByRole('button', { name: /^Menü: / }).tap();
      } else await chip.click({ button: 'right' });
      await expect(page.getByRole('menu', { name: /^Dokument:/ })).toBeVisible();
      await placeVia(page, touchInput);
      await expect(toast(page)).toContainText(/Auf „Allgemein“ gelegt|Liegt schon auf „Allgemein“/);
      expect(pathOf(page)).toBe('/');
      expect(paramOf(page, 'item')).toBe(link.itemId);
      await expect(details).toBeVisible();
      await expect.poll(() => storedCard(page, docCard(meta.id))).toBeDefined();
    });
  });
}

// ── 390: the toast with two actions fits ──

test.describe('r12c/p17c: Toast mit zwei Aktionen, Handy 390', { tag: ['@mobile', '@dokument', '@pinnwand'] }, () => {
  test('„Auf Pinnwand legen …“ from the library page: „Anzeigen“ and „Rückgängig“ each ≥ 44 px inside the screen; „Anzeigen“ shows the card on the pinboard', async ({ page }) => {
    await openLibrary(page);
    const row = page.locator(`${SCENE} [data-docrow="lib-4"]`);
      await row.scrollIntoViewIfNeeded();
    await expect(row).toBeVisible();
    const b = await boxOf(row);
    await longPress(page, { x: b.x + 60, y: b.y + 20 });
    await placeVia(page, true);
    await expect(toast(page)).toContainText('Auf „Allgemein“ gelegt');
    const vw = page.viewportSize()!.width;
    for (const name of ['Anzeigen', 'Rückgängig']) {
      const r = await boxOf(toast(page).getByRole('button', { name }));
      expect(r.height, `${name}: height`).toBeGreaterThanOrEqual(43.5);
      expect(r.width, `${name}: width`).toBeGreaterThanOrEqual(43.5);
      expect(r.x, `${name}: inside`).toBeGreaterThanOrEqual(0);
      expect(r.x + r.width, `${name}: inside`).toBeLessThanOrEqual(vw);
    }
    await toast(page).getByRole('button', { name: 'Anzeigen' }).tap();
    await expect.poll(() => pathOf(page)).toBe('/pinnwand');
    await expect.poll(async () => (await ui(page)).selected).toEqual([docCard('lib-4')]);
    // the phone shows the card chosen on the surface (a ring), not its route
    expect(page.url()).not.toMatch(/\/doc\//);
    await expect(card(page, docCard('lib-4'))).toBeVisible();
  });
});

// ── P17C-F1: „Ganz zeigen“ of a long document card – a finger's tap at 820 (and the mouse at 1440) ──

/** Makes the seed's three document cards long (40 more paragraphs, behind the store's back): their preview fades with „Ganz zeigen“. */
async function lengthenDocuments(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('documents', 'readwrite');
          const store = tx.objectStore('documents');
          for (const id of ['lib-1', 'lib-2', 'lib-3']) {
            const get = store.get(id);
            get.onsuccess = () => {
              const d = get.result as { markdown: string };
              const more = Array.from({ length: 40 }, (_, i) => `Absatz ${i + 1}: ein Satz, der die Vorschau des Dokuments verlängert.`);
              store.put({ ...d, markdown: `${d.markdown}\n\n${more.join('\n\n')}` });
            };
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      }),
  );
}

for (const [label, tag, touchInput] of [
  ['Maus 1440', '@desktop', false],
  ['iPad hoch 820', '@ipad', true],
] as const) {
  test.describe(`r12c/p17c: „Ganz zeigen“, ${label} (P17C-F1)`, { tag: [tag, '@pinnwand', '@dokument'] }, () => {
    test('„Ganz zeigen“ of a long document card lies beside its gesture area (44 px at touch, 28 with a mouse); a tap or click shows the document whole', async ({ page }) => {
      await openCanvas(page);
      await lengthenDocuments(page);
      await page.reload();
      await expect.poll(() => cards(page).count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(12);
      // 100 % (the full level from 90 %): the zoom chip's menu
      await press(page.locator(`${SCENE} [data-canvaszoom]`), touchInput);
      await press(menuItem(page, '100 %'), touchInput);
      await expect.poll(() => page.evaluate(() => (window as unknown as { __appCanvas: { camera(): { zoom: number } } }).__appCanvas.camera().zoom)).toBeCloseTo(1, 3);
      // the button stands beside the card's gesture area (CanvasCardControls), not in its face
      const whole = page.locator(`${SCENE} [data-cardcontrols] [data-cardwhole]`);
      await expect.poll(() => whole.count(), { message: 'a long document shows „Ganz zeigen“', timeout: 10_000 }).toBeGreaterThan(0);
      await expect(page.locator(`${SCENE} [data-canvascard] [data-cardwhole]`), 'no „Ganz zeigen“ inside a card’s face').toHaveCount(0);
      await page.waitForTimeout(300);
      // the button at a card's bottom: the mouse's wheel pans the view until one stands in it (the finger finds one at once at 820)
      let button: Locator | undefined;
      for (let i = 0; i < 6 && !button; i++) {
        try {
          button = await onScreen(whole, { inset: { top: 80, bottom: 80 } });
        } catch {
          const s = await boxOf(page.locator(`${SCENE} [data-canvas]`));
          await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
          await page.mouse.wheel(0, 200);
          await page.waitForTimeout(400);
        }
      }
      expect(button, 'a „Ganz zeigen“ in view').toBeDefined();
      button = button!;
      const id = await button.evaluate((el) => el.closest('[data-cardcontrols]')?.getAttribute('data-cardcontrols') ?? '');
      expect(id, 'the button belongs to a card').not.toBe('');
      const before = await boxOf(card(page, id));
      const b = await boxOf(button);
      console.log(`„Ganz zeigen“ ${label}: ${b.width.toFixed(1)} × ${b.height.toFixed(1)} px, Karte ${before.height.toFixed(1)} px hoch`);
      expect(b.height, '„Ganz zeigen“: 44 px at touch, 28 with a mouse').toBeGreaterThanOrEqual(touchInput ? 43.5 : 27.5);
      expect(b.y + b.height, 'on the card, at its bottom').toBeLessThanOrEqual(before.y + before.height + 0.5);
      expect(b.x, 'on the card').toBeGreaterThanOrEqual(before.x);
      if (process.env.APP_SHOTS) await page.screenshot({ path: `${process.env.APP_SHOTS}/ganz-zeigen-${touchInput ? 820 : 1440}.png`, clip: { x: before.x - 8, y: before.y + before.height - 120, width: Math.min(before.width + 16, 400), height: 128 } });
      if (touchInput) await tapAt(page, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
      else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      await expect(page.locator(`${SCENE} [data-cardcontrols="${id}"] [data-cardwhole]`), 'the press reached „Ganz zeigen“: the button is gone').toHaveCount(0);
      await expect.poll(async () => (await boxOf(card(page, id))).height, 'the card grows to the whole document').toBeGreaterThan(before.height + 40);
    });
  });
}
