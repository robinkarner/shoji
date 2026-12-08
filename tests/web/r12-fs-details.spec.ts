// r12fs/fs8 (Auftrag runde12-feinschliff, Paket fs8; Robin N056 point 11, V293: „löschen von element über seitenleiste bitte
// bestätigen lassen und das ... menü rechts davon ist redudnant.“; point 7, V289c: „bzw (neu) in der seitenleiste definierbar“;
// FS-E7, FS-E12, FS-E13, G7, G12): the details panel in the real browser.
// - r14-ru (E30; Robin N237 to VARIANTEN-2 question 3 – V293 overruled for a single element; L-78): the bin deletes a single item
//   at once with „Rückgängig“ – the item, its document link and its pinboard card come back –, the focus goes to the neighbour's
//   card. A week item of a series still asks („„<Titel>“ löschen?“ with its ways right-aligned under the bin, „Abbrechen“ with the
//   focus); Esc and „Abbrechen“ keep it. A view switch (browser back) closes an open question; the item stays.
//   Überholt (fs8): „The bin asks first“ for every item.
// - No „Mehr“ in any details (board, calendar, the pinboard's item card, the phone's route); the chosen pinboard card keeps its card
//   menu (Z12, W12). The right click keeps the full item menu, its „Löschen“ asks nothing.
// - „Aktionen“: Duplizieren (the copy's title marked in the details), Kopie nächste Woche (the toast names the week), Auf Pinnwand …
//   (one pinboard: at once with „Anzeigen“; two: a menu) – each one undo entry. The week stepper's middle opens the week list –
//   since r13-g30 (G30-E2, a proposal of the Leitung) the date picker in „week or day“ instead (its cases: tests/web/r13-g30.spec.ts).
// - „Fach“: „+ Element“ → „Di“ sets Tuesday and puts the card into „Di“; „Allgemein“ takes the date with a toast, undo gives it back.
// - Document chips: one document stands whole with „+“ ≤ 8 px beside it; four documents made after the opening fade at the edge.
// - Section order G12; 820 touch (overlay) and 390 (route) by finger with 44-px targets.
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { boxOf, expect, expectAddress, gotoReady, onScreen, openCanvasAt, scrimArmed, SEED_COLUMNS, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const W41 = '2026-W41';
const W42 = '2026-W42';
const TUESDAY = '2026-10-06';
const CANVAS = 'canvas-allgemein';
const details = (page: Page): Locator => page.locator(`${SCENE} [data-panel="details"]`);
const question = (page: Page): Locator => page.getByRole('alertdialog');
const toast = (page: Page): Locator => page.getByRole('alert');
const bin = (scope: Locator): Locator => scope.getByRole('button', { name: 'Element löschen', exact: true });
const docField = (page: Page): Locator => details(page).getByRole('textbox', { name: 'Dokument' });
const tabs = (page: Page): Locator => details(page).getByRole('tab');
const itemCardId = (itemId: string) => `${CANVAS}~item~${itemId}`;

interface StoredItem {
  id: string;
  title: string;
  columnId: string;
  week: string;
  date?: string;
  slotId?: string;
  doneAt?: number;
}
interface StoredLink {
  itemId: string;
  documentId: string;
}
interface StoredCard {
  id: string;
  kind: string;
  refId: string;
  canvasId: string;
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

/** Puts records into a store of the database (then the page is reloaded: the app reads it at its start). */
async function putRecords(page: Page, store: string, records: object[]): Promise<void> {
  await page.evaluate(
    ({ name, rows }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(name, 'readwrite');
          for (const r of rows) tx.objectStore(name).put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { name: store, rows: records },
  );
}

const storedItem = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);
const storedLinks = async (page: Page, itemId: string) => (await readStore<StoredLink>(page, 'item_documents')).filter((l) => l.itemId === itemId);
const storedCard = async (page: Page, id: string) => (await readStore<StoredCard>(page, 'canvas_cards')).find((c) => c.id === id);

/** An open task of KW 41 with a date, without documents and on no pinboard (its card stands in the board's first rows). */
async function plainTask(page: Page, skip: readonly string[] = []): Promise<StoredItem> {
  const [items, links, cards] = await Promise.all([readStore<StoredItem>(page, 'items'), readStore<StoredLink>(page, 'item_documents'), readStore<StoredCard>(page, 'canvas_cards')]);
  const busy = new Set([...links.map((l) => l.itemId), ...cards.filter((c) => c.kind === 'item').map((c) => c.refId), ...skip]);
  const it = items.find((i) => i.week === W41 && !!i.date && !i.doneAt && !busy.has(i.id));
  expect(it, 'a plain seed task of KW 41').toBeDefined();
  return it!;
}

/** The details of a task over the address; waits for the document section (after the glide). */
async function openDetails(page: Page, itemId: string): Promise<Locator> {
  await gotoReady(page, `/?item=${itemId}`);
  const d = details(page);
  await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
  return d;
}

/**
 * r13-g10 (G10-E1): „Neues Dokument“ on the line of the heading „Dokumente“, right of it, above the chip `chip` (the button 28 px
 * with the mouse, 44 at touch).
 */
async function expectPlusBesideHeading(page: Page, plus: Locator, chip: { y: number }): Promise<void> {
  const hb = await boxOf(details(page).getByText('DOKUMENTE', { exact: true }));
  const pb = await boxOf(plus);
  expect(Math.abs(pb.y + pb.height / 2 - (hb.y + hb.height / 2)), '„+“ on the heading’s line').toBeLessThanOrEqual(2);
  expect(pb.x, '„+“ right of the heading').toBeGreaterThan(hb.x + hb.width);
  expect(pb.y + pb.height, '„+“ above the chip row').toBeLessThanOrEqual(chip.y + 1);
}

/** „Neues Dokument“ in the details (r13-g10: the symbol beside the heading), type a line, Esc (saves, reading). */
async function newDocument(page: Page, text: string, touchInput = false): Promise<void> {
  const button = details(page).getByRole('button', { name: 'Neues Dokument' });
  if (touchInput) await button.tap();
  else await button.click();
  await expect(docField(page)).toBeFocused();
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
  await expect(tabs(page).filter({ hasText: text })).toHaveCount(1);
}

/** The question stands below the bin, right-aligned with it (or clamped to the edge), wholly in the window. */
async function expectBelow(page: Page, button: Locator): Promise<void> {
  const b = await boxOf(button);
  const q = await boxOf(question(page));
  const vp = page.viewportSize()!;
  expect(q.x, 'left in the window').toBeGreaterThanOrEqual(7.5);
  expect(q.x + q.width, 'right in the window').toBeLessThanOrEqual(vp.width - 7.5);
  expect(q.y + q.height, 'bottom in the window').toBeLessThanOrEqual(vp.height - 7.5);
  expect(q.width, 'min(320, window − 16)').toBeLessThanOrEqual(Math.min(320, vp.width - 16) + 0.5);
  expect(q.y, 'below the bin').toBeGreaterThanOrEqual(b.y + b.height - 0.5);
  expect(q.y - (b.y + b.height), 'right below the bin').toBeLessThanOrEqual(12);
  // right-aligned with the bin – unless the window's edge (8 px) clamps it (the phone's bin reaches into the padding)
  if (b.x + b.width > vp.width - 8) expect(q.x + q.width, 'clamped to the right edge').toBeGreaterThanOrEqual(vp.width - 8.5);
  else if (b.x + b.width - q.width >= 8) expect(Math.abs(q.x + q.width - (b.x + b.width)), 'right-aligned with the bin').toBeLessThanOrEqual(1);
}

/** A second pinboard (stored, then the app starts again). */
async function addPinboard(page: Page, title = 'Projekte'): Promise<void> {
  const now = Date.now();
  await putRecords(page, 'canvases', [{ id: 'canvas-zwei', title, order: 1, createdAt: now, updatedAt: now }]);
}

// ── the bin: a single item at once, a series item asks; delete and undo with link and card; focus; view switch ──

/** r14-ru (E30, L-78): the routines' seed and the details of a week item of a series (`rt-1~KW 42`) – the bin still asks there. */
async function seriesDetails(page: Page): Promise<Locator> {
  await gotoReady(page, '/?seed=42&weeks=6&cols=2&perCell=3&routines=3');
  const id = `rt-1~${W42}`;
  await expect.poll(() => storedItem(page, id), { timeout: 30_000 }).toBeDefined();
  return openDetails(page, id);
}

for (const [label, tags] of [
  ['Maus 1440', ['@desktop']],
  ['Tablet 1024', ['@tablet']],
] as const) {
  test.describe(`Details-Leiste: Löschen, ${label}`, { tag: [...tags, '@details', '@board'] }, () => {
    // r14-ru (E30; Robin N237 to VARIANTEN-2 question 3, L-78): V293 „löschen von element über seitenleiste bitte bestätigen lassen“
    // is overruled for a single element – the bin deletes at once, „Rückgängig“ takes it back. Überholt: „der Mülleimer fragt …“
    test('der Mülleimer löscht ein einzelnes Element ohne Rückfrage; „Rückgängig“ bringt es samt Dokument und Pinnwand-Karte; der Fokus steht danach am Nachbarn', async ({ page }) => {
      await gotoReady(page, '/');
      const task = await plainTask(page);
      const d = await openDetails(page, task.id);
      // a document and a pinboard card, both through the details (the „Aktionen“ chip: one pinboard → at once)
      await newDocument(page, 'Notiz zum Löschen');
      await d.getByRole('button', { name: 'Auf Pinnwand legen …' }).click();
      await expect(toast(page)).toContainText('Auf „Allgemein“ gelegt');
      await expect.poll(() => storedCard(page, itemCardId(task.id))).toBeDefined();
      const links = await storedLinks(page, task.id);
      expect(links.length).toBe(1);

      // the bin: item, link and card go without a question; one toast with „Rückgängig“; the focus on the neighbour's card
      await bin(d).click();
      await expect(question(page), 'no question (E30)').toHaveCount(0);
      await expect.poll(() => storedItem(page, task.id)).toBeUndefined();
      await expect.poll(() => storedCard(page, itemCardId(task.id))).toBeUndefined();
      await expect(toast(page)).toContainText('Element gelöscht · 1 Dokument bleibt unter „Markdown“');
      await expect
        .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest('[data-itemid]')?.getAttribute('data-itemid') ?? ''), { message: 'the focus on a neighbour card' })
        .not.toBe('');
      expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.closest('[data-itemid]')?.getAttribute('data-itemid'))).not.toBe(task.id);
      await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
      await expect.poll(() => storedItem(page, task.id)).toBeDefined();
      await expect.poll(async () => (await storedLinks(page, task.id)).length).toBe(1);
      await expect.poll(() => storedCard(page, itemCardId(task.id))).toBeDefined();
    });

    // r14-ru (E30): the question of the bin – now at a week item of a series – keeps its form (G7, fs8)
    test('ein Element einer Serie: der Mülleimer fragt unter sich („Abbrechen“ hat den Fokus), Esc und „Abbrechen“ lassen es', async ({ page }) => {
      const d = await seriesDetails(page);
      const id = `rt-1~${W42}`;
      await bin(d).click();
      await expect(question(page)).toBeVisible();
      await expect(question(page)).toHaveAccessibleName(/^„.+“ löschen\?$/);
      await expect(question(page).getByRole('button', { name: 'Abbrechen' })).toBeFocused();
      await expect(question(page).getByRole('radio')).toHaveText([/^Nur diese Woche/, /^Ab hier beenden/, /^Ganze Routine/]);
      await expectBelow(page, bin(d));
      const cancelBox = await boxOf(question(page).getByRole('button', { name: 'Abbrechen' }));
      const deleteBox = await boxOf(question(page).getByRole('button', { name: 'Löschen' }));
      expect(cancelBox.x, '„Abbrechen“ left of „Löschen“').toBeLessThan(deleteBox.x);
      expect(deleteBox.height, 'buttons 32 px with the mouse').toBeGreaterThanOrEqual(31.5);
      if (label === 'Maus 1440') await page.screenshot({ path: test.info().outputPath('frage-1440.png'), clip: { x: 0, y: 40, width: 560, height: 360 } });
      // Esc keeps it, the focus back on the bin
      await page.keyboard.press('Escape');
      await expect(question(page)).toHaveCount(0);
      await expect(bin(d)).toBeFocused();
      expect(await storedItem(page, id)).toBeDefined();
      // „Abbrechen“ keeps it
      await bin(d).click();
      await page.waitForTimeout(350); // the scrim's arming window is not the point here
      await question(page).getByRole('button', { name: 'Abbrechen' }).click();
      await expect(question(page)).toHaveCount(0);
      expect(await storedItem(page, id)).toBeDefined();
    });

    // r14-ru (L-78): the open question is the series item's now (a single item asks nothing)
    test('Rückfrage offen → Ansicht wechseln (Browser-Zurück) → zurück: keine Rückfrage, das Element ist unverändert da', async ({ page }) => {
      await seriesDetails(page);
      const id = `rt-1~${W42}`;
      const before = await storedItem(page, id);
      // a history entry of the calendar before the board
      await ansicht(page, 'Kalender');
      await expect.poll(() => new URL(page.url()).pathname).toBe('/calendar');
      await ansicht(page, 'Wochenboard');
      await expect.poll(() => new URL(page.url()).pathname).toBe('/');
      await expect(details(page)).toBeVisible();
      await bin(details(page)).click();
      await expect(question(page)).toBeVisible();
      await page.goBack();
      await expect.poll(() => new URL(page.url()).pathname).toBe('/calendar');
      await expect(question(page)).toHaveCount(0);
      await page.goForward();
      await expect.poll(() => new URL(page.url()).pathname).toBe('/');
      await page.waitForTimeout(300);
      await expect(question(page)).toHaveCount(0);
      expect(await storedItem(page, id)).toMatchObject({ title: before!.title, week: before!.week });
      await expect(details(page)).toBeVisible();
    });
  });
}

// ── no „Mehr“; the right click keeps the full menu; section order; Aktionen; week list; Fach; chips (1440) ──

test.describe('Details-Leiste bei 1440 (Maus)', { tag: ['@desktop', '@details', '@board', '@kalender'] }, () => {
  // Sammelrunde Los 1.0.1 (R14-GF3S-B3, Robin N222): the panel kept the previous item's scroll offset – the next one showed its
  // middle or end instead of its title
  test('ein anderes Element beginnt oben bei seinem Titel, auch wenn die Leiste vorher ganz unten stand (R14-GF3S-B3)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 600 });
    await gotoReady(page, '/');
    const first = await plainTask(page);
    const second = await plainTask(page, [first.id]);
    const d = await openDetails(page, first.id);
    const scrollTop = () =>
      d.evaluate((panel) => {
        const area = [...panel.querySelectorAll<HTMLElement>('*')].find((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1);
        return area ? { top: area.scrollTop, max: area.scrollHeight - area.clientHeight } : { top: -1, max: -1 };
      });
    // the first item's panel scrolled to its end
    await d.evaluate((panel) => {
      for (const el of panel.querySelectorAll<HTMLElement>('*')) if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1) el.scrollTop = el.scrollHeight;
    });
    await expect.poll(async () => (await scrollTop()).top, { message: 'die Leiste des ersten Elements steht unten' }).toBeGreaterThan(50);
    // the other item chosen on the board while the panel stays open
    await page.locator(`${SCENE} [data-itemid="${second.id}"]`).first().click({ position: { x: 12, y: 10 } });
    await expect(d).toHaveAttribute('data-detailsitem', second.id);
    await expect.poll(async () => (await scrollTop()).top, { message: 'das zweite Element beginnt oben' }).toBeLessThanOrEqual(1);
  });

  test('nirgends „Mehr“: Board, Kalender und Element-Karte der Pinnwand; die gewählte Karte behält ihr Kartenmenü; der Rechtsklick zeigt das volle Menü, sein „Löschen“ fragt nicht', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    const d = await openDetails(page, task.id);
    await expect(d.getByRole('button', { name: 'Mehr', exact: true })).toHaveCount(0);
    // r13-g8 (G8-E1, G8-E2): the bin stands in the head beside „Schließen“; the title row ends with „Erledigt“, whose circle stands at
    // the content's edge (the row reaches into the padding by the button's spare half) – before, the bin's symbol stood there
    const panel = await boxOf(d);
    const binBox = await boxOf(bin(d));
    const closeBox = await boxOf(d.getByRole('button', { name: 'Schließen', exact: true }));
    expect(Math.abs(binBox.y + binBox.height / 2 - (closeBox.y + closeBox.height / 2)), 'the bin in the head beside „Schließen“').toBeLessThanOrEqual(1);
    expect(binBox.x + binBox.width, 'left of „Schließen“').toBeLessThanOrEqual(closeBox.x + 0.5);
    await expect(d.locator('[data-titlerow] [aria-label="Element löschen"]'), 'not in the title row').toHaveCount(0);
    const doneBox = await boxOf(d.getByRole('checkbox', { name: 'Erledigt', exact: true }));
    expect(Math.abs(doneBox.x + doneBox.width - 6 - (panel.x + panel.width - 16)), 'the done circle at the content edge').toBeLessThanOrEqual(1.5);

    // calendar: a block's details – since r13-u2 (U-E7, Robin N069/N073) a click opens the block's card; its „Details“ the panel
    await gotoReady(page, '/calendar');
    const block = await onScreen(page.locator('[data-calpage="current"] [data-itemid]'), { inset: { top: 200, bottom: 40 } });
    await block.click();
    await page.locator(`${SCENE} [data-detailcard]`).getByRole('button', { name: 'Details', exact: true }).click();
    await expect(details(page)).toBeVisible();
    await expect(details(page).getByRole('button', { name: 'Mehr', exact: true })).toHaveCount(0);
    await expect(bin(details(page))).toBeVisible();

    // the pinboard: an item card's details have no „Mehr“, the chosen card its card menu
    await page.goto('/pinnwand');
    const cards = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`);
    await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThan(0);
    const cardId = (await cards.first().getAttribute('data-canvascard'))!;
    await page.locator(`${SCENE} [data-canvascard="${cardId}"]`).click({ position: { x: 12, y: 12 } });
    // since r13-u3 (U-E4, U-E8) a click chooses the card without the panel and readies its title (an item card as on the board):
    // Esc ends the title, the card stays chosen, the key I opens the panel
    await expect(page.locator(`${SCENE} [data-canvascard="${cardId}"]`)).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('Escape');
    await expect(page.locator(`${SCENE} [data-canvascard="${cardId}"]`)).toHaveAttribute('data-chosen', '1');
    await page.keyboard.press('i');
    const overlay = page.locator(`${SCENE} [data-overlay="details"] [data-panel="details"]`);
    await expect(overlay).toBeVisible();
    await expect(overlay.getByRole('button', { name: 'Mehr', exact: true })).toHaveCount(0);
    await expect(page.locator(`${SCENE} [data-cardmenu="${cardId}"]`).getByRole('button')).toBeVisible();

    // the right click on a board card: the full menu, „Löschen“ without a question
    await gotoReady(page, '/');
    const card = page.locator(`${SCENE} [data-itemid="${task.id}"][data-inline="1"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click({ button: 'right', position: { x: 12, y: 12 } });
    const menu = page.getByRole('menu', { name: /^Element: / });
    await expect(menu).toBeVisible();
    const labels = await menu.getByRole('menuitem').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
    // r13-u6 (U-E10, Robin N072 Frage 11): „Als Termin“ (K) after „Erledigt“ – one of the four ways to an appointment; r13-w3 (W3
    // requirement 7): „Wiederholen …“ after „Verschieben nach …“; r14-gf17 (GF17 requirement 7, K16): „Kopie nächste Woche“, the
    // name of the details (one table of action names); r14-kf (E32, Robin N257; L-78): „Kategorie ›“ in every item menu, also
    // where the item's column has no categories yet (its last row „Neue Kategorie …“); r14-ma1 (E53, Robin N283; L-78):
    // „Auswählen“ after „Titel bearbeiten“
    expect(labels).toEqual(['Öffnen', 'Titel bearbeiten', 'Auswählen', 'Erledigt', 'Als Termin', 'Kategorie', 'Verschieben nach …', 'Wiederholen …', 'Eine Woche früher', 'Eine Woche später', 'Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …', 'Löschen']);
    await menu.getByRole('menuitem', { name: 'Löschen' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect.poll(() => storedItem(page, task.id)).toBeUndefined();
    await expect(toast(page)).toContainText('Element gelöscht');
  });

  // r13-g9 (G9-E1, Robin N084 V392 „kurznotiz muss weiter rauf“): the short note stands right under the title row, without heading
  test('Abschnitte nach G12 und r13-g9: Titelzeile → Kurznotiz → Spalte → Fach → Woche → Tag → Zeit → Aktionen → Dokumente; „Aktionen“ steht ab dem ersten Bild', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    const sport = (await page.locator(`${SCENE} [data-colhead]`).filter({ hasText: SEED_COLUMNS[2] }).first().getAttribute('data-colhead'))!;
    const col = (await readStore<{ id: string }>(page, 'columns')).find((c) => c.id === sport)!;
    // r13-u7 (U7 requirement 5): a column of the kind „Wochentage“ shows no „Fach“ (the day row says it) – an „Eigene“ one does
    await putRecords(page, 'columns', [{ ...col, slots: [{ id: 's-a', label: 'Morgens' }, { id: 's-b', label: 'Abends' }] }]);
    await putRecords(page, 'items', [{ ...(await storedItem(page, task.id))!, columnId: sport }]);
    // the opening's first frames: „Aktionen“ is there before the document section is ready (after the glide)
    await gotoReady(page, '/');
    await page.evaluate(() => {
      const w = window as unknown as { __act: { actions: boolean; chips: string | null }[]; __on: boolean };
      w.__act = [];
      w.__on = true;
      const tick = () => {
        if (!w.__on) return;
        const d = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
        if (d) w.__act.push({ actions: [...d.querySelectorAll('[role="button"]')].some((b) => (b.textContent ?? '').includes('Kopie nächste Woche')), chips: d.querySelector('[data-docsection]')?.getAttribute('data-docsection') ?? null });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const card = page.locator(`${SCENE} [data-itemid="${task.id}"][data-inline="1"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    const d = details(page);
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __act: { actions: boolean; chips: string | null }[]; __on: boolean };
      w.__on = false;
      return w.__act;
    });
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every((f) => f.actions), '„Aktionen“ in every frame of the opening').toBe(true);
    expect(frames.some((f) => f.chips === 'pending'), 'the document section came later (r13-g10: a task without documents has no chip row)').toBe(true);
    await page.keyboard.press('Escape'); // the click's title edit in the card
    const y = async (l: Locator) => (await boxOf(l)).y;
    const eyebrow = (name: string) => d.getByText(name, { exact: true });
    // r13-g8 (G8-E1): the switch „Aufgabe · Termin“ and the bin in the head, then the title row (Titel · Erledigt), the column
    expect(Math.abs((await y(d.locator('[data-kindswitch]'))) - (await y(bin(d)))), 'switch and bin in the head').toBeLessThanOrEqual(8);
    const order = [
      await y(bin(d)),
      await y(d.getByRole('checkbox', { name: 'Erledigt', exact: true })),
      await y(d.locator('[data-shortnote]')),
      await y(d.getByRole('button', { name: SEED_COLUMNS[0] })),
      // r14-kg1 (ME13, Form E; L-78, found in the closing run of r14-ze): „Fach“ is a row with its name left, no heading „FACH“
      await y(d.getByText('Fach', { exact: true })),
      await y(eyebrow('WOCHE')),
      await y(eyebrow('TAG')),
      // r14-dz (E45, N283; L-78, überholt: the heading „ZEIT“): the form from „Zeit“ on without a heading
      await y(d.locator('[data-timeform]')),
      await y(eyebrow('AKTIONEN')),
      await y(eyebrow('DOKUMENTE')),
    ];
    expect(order, 'G12').toEqual([...order].sort((a, b) => a - b));
    await page.screenshot({ path: test.info().outputPath('details-1440.png'), clip: { ...(await boxOf(d)), height: 760 } });
    await expect(eyebrow('KURZNOTIZ'), 'r13-g9: no heading „Kurznotiz“').toHaveCount(0);
    // „Aktionen“ and the head of „Dokumente“
    await eyebrow('AKTIONEN').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const panel = await boxOf(d);
    const act = await boxOf(eyebrow('AKTIONEN'));
    await page.screenshot({ path: test.info().outputPath('aktionen-1440.png'), clip: { x: panel.x, y: Math.max(0, act.y - 90), width: panel.width, height: 260 } });
  });

  test('Aktionen: Duplizieren öffnet den Titel der Kopie markiert, Kopie nächste Woche nennt die Woche, Auf Pinnwand mit einer und mit zwei Pinnwänden – je ein Rückgängig', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    const d = await openDetails(page, task.id);
    const known = new Set((await readStore<StoredItem>(page, 'items')).map((i) => i.id));
    const copies = async () => (await readStore<StoredItem>(page, 'items')).filter((i) => !known.has(i.id));
    // Duplizieren: the details follow the copy, its title marked
    const dup = d.getByRole('button', { name: 'Duplizieren', exact: true });
    // r14-dz (E46, N283 „wie in A … so untereinander“; L-78, überholt: a 32-px chip with the key as its tooltip): a list row of the
    // menus' build, 36 px with the mouse, the key shown at its end
    expect((await boxOf(dup)).height, 'Listenzeile 36 px').toBeCloseTo(36, 0);
    await expect(dup).toContainText('Strg+D');
    await dup.click();
    await expect.poll(async () => (await copies()).length).toBe(1);
    const copy = (await copies())[0];
    expect(copy).toMatchObject({ title: task.title, week: W41, columnId: task.columnId });
    await expectAddress(page, `/?item=${copy.id}`);
    const title = details(page).locator('textarea[aria-label="Titel"]');
    await expect(title).toBeFocused();
    expect(await title.evaluate((el) => [(el as HTMLInputElement).selectionStart, (el as HTMLInputElement).selectionEnd, (el as HTMLInputElement).value.length])).toEqual([0, task.title.length, task.title.length]);
    await page.keyboard.press('Escape');
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await copies()).length).toBe(0);

    // Kopie nächste Woche: the toast names the week, one undo
    await gotoReady(page, `/?item=${task.id}`);
    const next = details(page).getByRole('button', { name: 'Kopie nächste Woche' });
    // r14-gf17 (GF17 requirement 7, K16): the row names the action as the menu does – r14-dz (E46; L-78, überholt: the tooltip
    // „Kopie nächste Woche (⇧D)“): its key stands at its end
    await expect(next).toHaveAccessibleName('Kopie nächste Woche');
    // (r14-bf, P33; L-78: before „⇧D“)
    await expect(next).toContainText('Umschalt+D');
    await next.click();
    await expect(toast(page)).toContainText('In KW 42 dupliziert');
    await expect.poll(async () => (await copies()).map((i) => i.week)).toEqual([W42]);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await copies()).length).toBe(0);

    // one pinboard: at once, the toast with „Anzeigen“ and „Rückgängig“
    await details(page).getByRole('button', { name: 'Auf Pinnwand legen …' }).click();
    await expect(toast(page)).toContainText('Auf „Allgemein“ gelegt');
    await expect(toast(page).getByRole('button', { name: 'Anzeigen' })).toBeVisible();
    await expect.poll(() => storedCard(page, itemCardId(task.id))).toBeDefined();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => storedCard(page, itemCardId(task.id))).toBeUndefined();

    // two pinboards: a menu under the chip
    await addPinboard(page);
    await openDetails(page, task.id);
    const pin = details(page).getByRole('button', { name: 'Auf Pinnwand legen …' });
    await expect(pin).toHaveAttribute('aria-haspopup', 'menu');
    await pin.click();
    const menu = page.getByRole('menu', { name: 'Auf Pinnwand legen' });
    await expect(menu).toBeVisible();
    await expect(pin).toHaveAttribute('aria-expanded', 'true');
    await menu.getByRole('menuitem', { name: 'Auf „Projekte“ legen' }).click();
    await expect(toast(page)).toContainText('Auf „Projekte“ gelegt');
    await expect.poll(() => storedCard(page, `canvas-zwei~item~${task.id}`)).toBeDefined();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => storedCard(page, `canvas-zwei~item~${task.id}`)).toBeUndefined();
  });

  test('dieselbe Rückfrage beim Löschen einer Pinnwand (ConfirmDialog, W11): Esc und „Abbrechen“ lassen sie, „Löschen“ nimmt sie', async ({ page }) => {
    await gotoReady(page, '/');
    await addPinboard(page);
    await page.goto('/pinnwand');
    await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
    const chip = page.locator(`${SCENE} [data-canvaschip]`);
    await chip.click();
    await page.getByRole('menuitemradio', { name: 'Projekte' }).click();
    await expect(chip).toHaveAccessibleName('Pinnwände: Projekte');
    const ask = async () => {
      await chip.click();
      await page.getByRole('menuitem', { name: 'Pinnwand löschen …' }).click();
      await expect(question(page)).toHaveAccessibleName('„Projekte“ löschen?');
      await expect(question(page)).toContainText('0 Karten gehen mit. Notizen, Dokumente und Elemente bleiben.');
      await expect(question(page).getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    };
    await ask();
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    await ask();
    await page.waitForTimeout(350);
    await question(page).getByRole('button', { name: 'Abbrechen' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(chip).toHaveAccessibleName('Pinnwände: Projekte');
    await ask();
    await question(page).getByRole('button', { name: 'Löschen' }).click();
    await expect(question(page)).toHaveCount(0);
    await expect(chip).not.toHaveAccessibleName('Pinnwände: Projekte');
    await chip.click();
    await expect(page.getByRole('menuitemradio', { name: 'Projekte' })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  // r13-g30 (G30-E2, a proposal of the Leitung beyond V431): the list −4 … +4 with „Andere …“ gave way to the date picker in
  // „week or day“ – the same two ways checked: one week on (the list's +1, now the week cell of KW 42) and a typed far week (before
  // „Andere …“ with „50“, now „50“ in the picker's field), each one undo entry; the focus back on the middle
  test('Woche wählen: die Mitte des Steppers öffnet die Datumsauswahl (Woche oder Tag) mit der eigenen Woche gewählt; KW 42 verschiebt, getippt „50“ ebenso – je ein Rückgängig', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    const d = await openDetails(page, task.id);
    const pick = d.getByRole('button', { name: /^Woche wählen: KW 41 · / });
    await expect(pick).toHaveAttribute('aria-haspopup', 'dialog');
    await pick.click();
    const dialog = page.getByRole('dialog', { name: 'Woche wählen' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(`[data-dpkw="${W41}"]`)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('menuitem', { name: 'Andere Woche eingeben' })).toHaveCount(0);
    await dialog.locator(`[data-dpkw="${W42}"]`).click();
    await expect.poll(async () => (await storedItem(page, task.id))?.week).toBe(W42);
    await expect(dialog).toHaveCount(0);
    await expect(d.getByRole('button', { name: /^Woche wählen: KW 42 · / })).toBeFocused();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedItem(page, task.id))?.week).toBe(W41);
    // a typed far week: KW 50
    await d.getByRole('button', { name: /^Woche wählen: KW 41 · / }).click();
    await expect(dialog).toBeVisible();
    await page.keyboard.type('50');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await storedItem(page, task.id))?.week).toBe('2026-W50');
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await storedItem(page, task.id))?.week).toBe(W41);
  });

  test('Fach: „+ Element“ → „Di“ setzt Dienstag und legt das Kasterl in „Di“; „Allgemein“ nimmt das Datum mit Toast, „Rückgängig“ gibt es zurück', async ({ page }) => {
    await gotoReady(page, '/');
    const sport = (await page.locator(`${SCENE} [data-colhead]`).filter({ hasText: SEED_COLUMNS[2] }).first().getAttribute('data-colhead'))!;
    const col = (await readStore<{ id: string }>(page, 'columns')).find((c) => c.id === sport)!;
    await putRecords(page, 'columns', [{ ...col, slots: [{ id: 's-mo', label: 'Mo', weekday: 1 }, { id: 's-di', label: 'Di', weekday: 2 }, { id: 's-notes', label: 'Notizen' }] }]);
    await gotoReady(page, '/');
    // „+ Element“ of the Sport cell in KW 41
    const head = await boxOf(page.locator(`${SCENE} [data-colhead="${sport}"]`).first());
    // r14-al1 (R14-AL1-B3, L-78 with N283): a cell's button is named with its column and week – „Aufgabe in Sport, KW 41 anlegen“
    const adds = page.locator(`${SCENE} [data-boardweek="${W41}"]`).getByRole('button', { name: /^Aufgabe in .+, KW \d+ anlegen$/ });
    const n = await adds.count();
    let add: Locator | undefined;
    for (let i = 0; i < n && !add; i++) {
      const b = await boxOf(adds.nth(i));
      if (b.x + b.width / 2 > head.x && b.x + b.width / 2 < head.x + head.width) add = adds.nth(i);
    }
    expect(add, '„+ Element“ of the Sport cell').toBeDefined();
    await add!.scrollIntoViewIfNeeded();
    const known = new Set((await readStore<StoredItem>(page, 'items')).map((i) => i.id));
    await add!.click();
    await expect.poll(async () => (await readStore<StoredItem>(page, 'items')).filter((i) => !known.has(i.id)).length).toBe(1);
    const fresh = (await readStore<StoredItem>(page, 'items')).find((i) => !known.has(i.id))!;
    expect(fresh).toMatchObject({ columnId: sport, week: W41 });
    expect(fresh.date, '„+ Element“ creates in „Allgemein“, without a day').toBeUndefined();
    await page.keyboard.press('Escape');
    await gotoReady(page, `/?item=${fresh.id}`);
    const d = details(page);
    const allgemein = d.getByRole('button', { name: 'Fach: Allgemein' });
    await expect(allgemein).toHaveAttribute('aria-pressed', 'true');
    await d.getByRole('button', { name: 'Fach: Di' }).click();
    await expect.poll(async () => (await storedItem(page, fresh.id))?.date).toBe(TUESDAY);
    await expect(d.getByRole('button', { name: 'Fach: Di' })).toHaveAttribute('aria-pressed', 'true');
    // the card stands in the frame „Di“ of its cell, and the day segment shows Tuesday
    const frame = page.locator(`${SCENE} [data-slotframe="${W41}/${sport}/s-di"]`);
    const fb = await boxOf(frame);
    const cb = await boxOf(page.locator(`${SCENE} [data-itemid="${fresh.id}"][data-inline="1"]`));
    expect(cb.y >= fb.y - 0.5 && cb.y + cb.height <= fb.y + fb.height + 0.5, 'the card inside „Di“').toBe(true);
    await expect(d.getByRole('button', { name: /Dienstag/ }).first()).toHaveAttribute('aria-pressed', 'true');
    // a plain compartment keeps the date
    await d.getByRole('button', { name: 'Fach: Notizen' }).click();
    await expect.poll(async () => (await storedItem(page, fresh.id))?.slotId).toBe('s-notes');
    expect((await storedItem(page, fresh.id))?.date).toBe(TUESDAY);
    // back to „Di“, then „Allgemein“: the binding date goes, never silently
    await d.getByRole('button', { name: 'Fach: Di' }).click();
    await expect.poll(async () => (await storedItem(page, fresh.id))?.slotId).toBeUndefined();
    await d.getByRole('button', { name: 'Fach: Allgemein' }).click();
    await expect(toast(page)).toContainText('Aus Fach „Di“ genommen · Datum entfernt');
    await expect.poll(async () => (await storedItem(page, fresh.id))?.date).toBeUndefined();
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(async () => (await storedItem(page, fresh.id))?.date).toBe(TUESDAY);
    await page.screenshot({ path: test.info().outputPath('fach-1440.png'), clip: { ...(await boxOf(d)), height: 300 } });
  });

  // r14-gf8 Nachbesserung (R14-GF8-G3, Robin N222 „diese Overflows … brutale Schlitzer“; überholt: the one-line row that faded at
  // its edges and scrolled with the wheel, fs8 Anf. 8): four documents wrap into lines, every chip whole inside the row
  test('Chips: vier Dokumente, nach dem Öffnen angelegt – die Reihe bricht um, kein Chip am Rand geschnitten, nichts rollt seitlich; ein Dokument steht ungekürzt, „+“ neben der Überschrift', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    await openDetails(page, task.id);
    await newDocument(page, 'Packliste Herbst');
    const chip = tabs(page).first();
    const plus = details(page).getByRole('button', { name: 'Neues Dokument' });
    const title = chip.locator('div[dir="auto"]').last();
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the title whole').toBe(true);
    const cb = await boxOf(details(page).locator('[data-docchip]').first());
    // r13-g10 (G10-E1, Robin V411): „Neues Dokument“ is a small symbol beside the heading „Dokumente“, above the chip row (before:
    // right after the last chip)
    await expectPlusBesideHeading(page, plus, cb);
    for (const t of ['Route Harzquerung', 'Proviant und Wasser', 'Notfallnummern']) await newDocument(page, t);
    const row = details(page).locator('[data-docchips="ready"]');
    await expect(row.getByRole('tab')).toHaveCount(4);
    // every chip inside the row (the newest at the end too), on more than one line; nothing scrolls sideways, nothing fades
    const rb = await boxOf(row);
    const chips = await row.locator('[data-docchip]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, right: r.right, y: r.y })));
    for (const c of chips) {
      expect(c.x).toBeGreaterThanOrEqual(rb.x - 0.5);
      expect(c.right).toBeLessThanOrEqual(rb.x + rb.width + 0.5);
    }
    expect(new Set(chips.map((c) => Math.round(c.y))).size, 'four chips in a 1440 panel: more than one line').toBeGreaterThan(1);
    expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth), 'no sideways scroll').toBeLessThan(1);
    await expect(details(page).locator('[data-docscroller]')).toHaveCount(0);
    // the short titles whole (überholt: from two documents on every title at most 128 px – in lines a title is cut only where its
    // chip fills a line, R14-GF8-G3)
    const cut = await details(page)
      .getByRole('tab')
      .evaluateAll((els) => els.map((e) => [...e.querySelectorAll('div[dir="auto"]')].pop()!).filter((t) => t.scrollWidth > t.clientWidth + 1).length);
    expect(cut, 'four short titles, all whole').toBe(0);
    const rowBox = await boxOf(details(page).locator('[data-docchips="ready"]'));
    await page.screenshot({ path: test.info().outputPath('chips-1440.png'), clip: { ...rowBox, y: rowBox.y - 8, height: rowBox.height + 16 } });
  });
});

// ── 820 touch: the overlay by finger ──

// r14-sl1 (E19, L-78): at 820 the board's details stand beside it (überholt: „Overlay“)
test.describe('Details-Leiste am iPad hoch 820 (neben dem Board, Touch)', { tag: ['@ipad', '@details', '@board'] }, () => {
  // r14-ru (E30, L-78): the bin of a single item deletes at once; the question by finger is the series item's (überholt: the
  // question of every item)
  test('Mülleimer per Tipp löscht ohne Frage, Rückgängig; die Frage einer Serie im Bildschirm, Tasten ≥ 44 px; „Aktionen“ und Wochenliste per Finger; ein Dokument ungekürzt, „+“ neben der Überschrift', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    const d = await openDetails(page, task.id);
    await expect(page.locator(`${SCENE} [data-side="details"]`)).toHaveAttribute('data-sidestate', 'open');
    await expect(d.getByRole('button', { name: 'Mehr', exact: true })).toHaveCount(0);
    // „Aktionen“: 44-px targets
    for (const name of ['Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …']) {
      const b = await boxOf(d.getByRole('button', { name, exact: true }));
      expect(b.height, `${name}: 44 px to hit`).toBeGreaterThanOrEqual(43.5);
    }
    // one document whole (CHIPS: before, the chip cut „Packliste H…“); r13-g10 (G10-E1): „+“ beside the heading, 44 px to hit
    await newDocument(page, 'Packliste Herbst', true);
    const title = tabs(page).first().locator('div[dir="auto"]').last();
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the title whole').toBe(true);
    const cb = await boxOf(d.locator('[data-docchip]').first());
    const plus = d.getByRole('button', { name: 'Neues Dokument' });
    await expectPlusBesideHeading(page, plus, cb);
    expect((await boxOf(plus)).height, '„+“: 44 px to hit').toBeGreaterThanOrEqual(43.5);
    await page.screenshot({ path: test.info().outputPath('chips-820.png'), clip: { x: 0, y: cb.y - 12, width: 330, height: 68 } });
    // the week by finger (r13-g30: the picker's week cell instead of the list's row +1, 44 px to hit)
    await d.getByRole('button', { name: /^Woche wählen: / }).tap();
    const weeks = page.getByRole('dialog', { name: 'Woche wählen' });
    await expect(weeks).toBeVisible();
    await scrimArmed(page); // R13-G30-B3: the scrim's arming window (no fixed wait)
    const kw = weeks.locator(`[data-dpkw="${W42}"]`);
    const kb = await boxOf(kw);
    expect(Math.min(kb.width, kb.height)).toBeGreaterThanOrEqual(43.5);
    await kw.tap();
    await expect.poll(async () => (await storedItem(page, task.id))?.week).toBe(W42);
    // the bin by finger: deleted without a question, „Rückgängig“ brings it back
    await bin(d).tap();
    await expect.poll(() => storedItem(page, task.id)).toBeUndefined();
    await expect(question(page), 'no question (E30)').toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
    await expect.poll(() => storedItem(page, task.id)).toBeDefined();
    // the question of a series item by finger
    const s = await seriesDetails(page);
    await bin(s).tap();
    await expect(question(page)).toBeVisible();
    await expectBelow(page, bin(s));
    for (const name of ['Abbrechen', 'Löschen']) {
      const b = await boxOf(question(page).getByRole('button', { name }));
      expect(Math.min(b.width, b.height), `${name}: ≥ 44 px`).toBeGreaterThanOrEqual(43.5);
    }
    await page.waitForTimeout(400); // the scrim's arming window: the opening tap's ghost click must not close it
    await expect(question(page)).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('frage-820.png'), clip: { x: 0, y: 40, width: 420, height: 400 } });
    await question(page).getByRole('button', { name: 'Abbrechen' }).tap();
    await expect(question(page)).toHaveCount(0);
    expect(await storedItem(page, `rt-1~${W42}`)).toBeDefined();
  });
});

// FS8-DETAILS-LEISTE-B3: at 1180 × 820 touch the week list (ten 44-px rows) fit neither below nor above the stepper. r13-g30: the
// date picker stands there instead (G26-E3: below, above, or – room on neither side – clamped, wholly in the window), its week
// cells 44 px; one on still moves
test.describe('Details-Leiste am iPad quer 1180 (Touch): Woche wählen', { tag: ['@ipad', '@details', '@board'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 } });
  test('die Datumsauswahl steht ganz im Fenster, die KW-Zellen 44 px; KW 42 verschiebt', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    const d = await openDetails(page, task.id);
    const pick = d.getByRole('button', { name: /^Woche wählen: KW 41 · / });
    await pick.tap();
    const dialog = page.getByRole('dialog', { name: 'Woche wählen' });
    await expect(dialog).toBeVisible();
    await expect(page.locator('[data-datepicker]')).toHaveAttribute('data-datepicker', 'docked');
    const m = await boxOf(dialog);
    expect(m.y, 'in the window (top)').toBeGreaterThanOrEqual(8 - 0.5);
    expect(m.y + m.height, 'in the window (bottom)').toBeLessThanOrEqual(820 - 8 + 0.5);
    expect(m.x + m.width, 'in the window (right)').toBeLessThanOrEqual(1180 - 8 + 0.5);
    const kw = dialog.locator(`[data-dpkw="${W42}"]`);
    const kb = await boxOf(kw);
    expect(Math.min(kb.width, kb.height)).toBeGreaterThanOrEqual(43.5);
    await scrimArmed(page); // R13-G30-B3: the scrim's arming window (no fixed wait)
    await kw.tap();
    await expect.poll(async () => (await storedItem(page, task.id))?.week).toBe(W42);
    await expect(dialog).toHaveCount(0);
  });
});

// ── 390: the route by finger; the pinboard card keeps its menu (Z12) ──

test.describe('Details-Route am Handy 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  // r14-ru (E30, L-78): the bin of a single item deletes at once and the route closes (überholt: „die Rückfrage im Bildschirm …,
  // „Löschen“ schließt die Route“ – the question by finger is the series item's below)
  test('per Tipp: kein „Mehr“, der Mülleimer löscht ohne Frage und schließt die Route; Rückgängig holt das Element', async ({ page }) => {
    await gotoReady(page, '/');
    const task = await plainTask(page);
    await gotoReady(page, `/item/${task.id}`);
    const d = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's opening window (D12)
    await expect(d.getByRole('button', { name: 'Mehr', exact: true })).toHaveCount(0);
    for (const name of ['Duplizieren', 'Kopie nächste Woche', 'Auf Pinnwand legen …']) expect((await boxOf(d.getByRole('button', { name, exact: true }))).height).toBeGreaterThanOrEqual(43.5);
    const b = await boxOf(bin(d));
    expect(b.x + b.width, 'the bin in the window').toBeLessThanOrEqual(390);
    await bin(d).tap();
    await expect.poll(() => storedItem(page, task.id)).toBeUndefined();
    await expect(question(page), 'no question (E30)').toHaveCount(0);
    await expect.poll(() => new URL(page.url()).pathname).not.toMatch(/^\/item\//);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
    await expect.poll(() => storedItem(page, task.id)).toBeDefined();
  });

  // FS8-DETAILS-LEISTE-B1: the question hangs at the app root – closing the route is no view switch, so the bin takes it along.
  // r14-ru (E30, L-78): the question is the series item's (a single item asks nothing); its form by finger as before
  test('Rückfrage einer Serie offen (im Bildschirm, 44-px-Tasten) → Zurück schließt die Route: die Rückfrage geht mit, nichts ist gelöscht', async ({ page }) => {
    await gotoReady(page, '/?seed=42&weeks=6&cols=2&perCell=3&routines=3');
    const id = `rt-1~${W41}`;
    await expect.poll(() => storedItem(page, id), { timeout: 30_000 }).toBeDefined();
    // a tap on the routine's phone card of KW 41 opens its route (in the app's own history, so „Zurück“ returns to the board); the
    // card by its name „<Titel>, <Spalte>“
    const title = (await storedItem(page, id))!.title;
    const card = page.locator(`[data-mpage="${W41}"]`).getByRole('button', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, `) }).first();
    await card.scrollIntoViewIfNeeded();
    const c = await boxOf(card);
    await page.touchscreen.tap(c.x + 30, c.y + c.height / 2);
    await expectAddress(page, /^\/item\/[^/?]+$/);
    const d = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's opening window (D12)
    await bin(d).tap();
    await expect(question(page)).toBeVisible();
    await expectBelow(page, bin(d));
    for (const name of ['Abbrechen', 'Löschen']) expect((await boxOf(question(page).getByRole('button', { name }))).height).toBeGreaterThanOrEqual(43.5);
    await page.waitForTimeout(400);
    await page.screenshot({ path: test.info().outputPath('frage-390.png'), clip: { x: 0, y: 0, width: 390, height: 420 } });
    await page.goBack();
    // back on the board: the path exactly (the routine seed's query may stay)
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    await expect(question(page)).toHaveCount(0);
    expect(await storedItem(page, id), 'the item is still there').toBeDefined();
  });

  // Z12 (W12): at 390 a tap on an item card opens its route at once – the card never stands chosen with its own „⋯“. So the route
  // keeps the card menu, in its head beside „Schließen“ („Kartenmenü“, as the document route's head) – never in the title row
  test('Pinnwand (Z12): der Tipp auf eine Element-Karte öffnet die Route; keine „Mehr“ in der Titelzeile, das Kartenmenü steht im Kopf und öffnet', async ({ page }) => {
    // r12fs/fs10 (Anf. 5): the phone starts at 100 % at the top-left card – the item cards (x 1200) in view as a remembered view
    await openCanvasAt(page, { x: 1200 - 16, y: 192 - 96, zoom: 1 });
    const cards = page.locator(`${SCENE} [data-canvascard][data-cardkind="item"]`);
    await expect.poll(() => cards.count(), { timeout: 60_000 }).toBeGreaterThan(0);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const card = await onScreen(cards, { inset: { top: 80, bottom: 80 } });
    const id = (await card.getAttribute('data-canvascard'))!;
    const cb = await boxOf(card);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cb.x + 20, y: cb.y + 15, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    await expect.poll(() => new URL(page.url()).pathname).toMatch(/^\/item\//);
    expect(new URL(page.url()).searchParams.get('card')).toBe(id);
    const d = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's opening window (D12)
    await expect(d.getByRole('button', { name: 'Mehr', exact: true })).toHaveCount(0);
    const cardMenu = d.getByRole('button', { name: 'Kartenmenü' });
    await expect(cardMenu).toBeVisible();
    const head = await boxOf(d.getByRole('button', { name: 'Schließen', exact: true }));
    const cm = await boxOf(cardMenu);
    expect(Math.abs(cm.y - head.y), 'in the head beside „Schließen“').toBeLessThanOrEqual(1);
    // r13-g8: the bin stands in the head too – the card menu between it and „Schließen“, above the title row
    expect(cm.y + cm.height, 'above the title row').toBeLessThanOrEqual((await boxOf(d.locator('[data-titlerow]'))).y);
    expect(cm.x, 'right of the bin').toBeGreaterThanOrEqual((await boxOf(bin(d))).x + (await boxOf(bin(d))).width - 0.5);
    await cardMenu.tap();
    const menu = page.getByRole('menu', { name: /^Karte: / });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: 'Von der Pinnwand entfernen' })).toBeVisible();
    await expect(cardMenu).toHaveAttribute('aria-expanded', 'true');
  });
});
