// Board am Desktop (1440 × 900, Panel in-flow) und Tablet (1024 × 768, Panel als Overlay) – Plan §11, §6.1/§6.2/§6.5/§6.7 Nr. 4.
// Maus-Drag über page.mouse, Undo per Toast und Strg+Z, Tastaturkürzel ändern die Adresse nicht.

import type { Locator, Page } from '@playwright/test';

import { ansicht } from './ansicht';
import { CURRENT_WEEK, SEED_COLUMNS, SEED_ITEM, centerOf, columnHeader, expect, expectAddress, gotoReady, mouseDrag, onScreen, pathAndSearch, test } from './fixtures';

/**
 * Ein sichtbares Kasterl der aktuellen Woche in Spalte `col` (1-basiert; Seed-Woche 4 = KW 41) – mit Abstand zu den
 * Auto-Scroll-Zonen (60 px am Rand des Scroll-Containers) und zum Toast. Liefert einen Locator über die Id (stabil nach Re-Render).
 */
async function currentWeekCard(page: Page, col: number): Promise<{ id: string; card: Locator }> {
  const picked = await onScreen(page.locator(`[data-itemid^="it-4-col-${col}-"]`), { inset: { top: 180, bottom: 120 } });
  const id = await picked.getAttribute('data-itemid');
  if (!id) throw new Error('Kasterl ohne data-itemid');
  return { id, card: page.locator(`[data-itemid="${id}"]`) };
}

/** Name der Spalte, in deren Kopfbreite die Mitte des Kasterls liegt. */
async function columnOf(page: Page, card: Locator): Promise<string | undefined> {
  const c = await centerOf(card);
  for (const name of SEED_COLUMNS) {
    const h = await columnHeader(page, name).boundingBox();
    if (h && c.x >= h.x && c.x <= h.x + h.width) return name;
  }
  return undefined;
}

/** Adresse bleibt das Board: Pfad „/“, als Suchparameter höchstens ?item= (Plan §6.7 Nr. 4: Tastatur ändert die URL nicht). */
async function expectBoardAddress(page: Page): Promise<void> {
  const u = new URL(page.url());
  expect(u.pathname, `Pfad nach Tastendruck (${pathAndSearch(page)})`).toBe('/');
  expect([...u.searchParams.keys()].filter((k) => k !== 'item'), `Suchparameter (${pathAndSearch(page)})`).toEqual([]);
}

const inspectorClose = (page: Page) => page.getByRole('button', { name: /^(Zuklappen|Schließen)$/ });
/** The open title edit a click started (r12s/p10): in the card, or in the details' title where the overlay covers the card. */
const titleEdit = (page: Page) => page.locator('[data-tabscene="active"] [data-itemid] textarea, [data-panel="details"] textarea[aria-label="Titel"]');

test.describe('Board', { tag: ['@desktop', '@tablet', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('zeigt die Spalten und die aktuelle Woche KW 41', { tag: '@smoke' }, async ({ page }) => {
    for (const name of SEED_COLUMNS) await expect(columnHeader(page, name)).toBeVisible();
    await expect(await onScreen(page.getByText(CURRENT_WEEK, { exact: true }))).toBeVisible();
    await expect(page.locator('[aria-label="Heute"]').first()).toBeAttached();
  });

  test('nach Kalender → Board nie leer: ab dem ersten Board-Frame Kasterl der aktuellen Woche im Bild', async ({ page }) => {
    const visibleCards = () =>
      page.evaluate(() => [...document.querySelectorAll('[data-itemid]')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight && r.width > 0; }).length);
    for (let k = 0; k < 2; k++) {
      await ansicht(page, 'Kalender');
      // the calendar stands (r14-sl1: its head – the word „Ablage“ shows only with the bar open, not at 1024 with the drawer, r14-ka2)
      await expect(page.locator('[data-tabscene="active"] [data-calhead]').first()).toBeVisible();
      // je Animationsframe nach dem Wechsel zählen: kein Board-Frame ohne sichtbare Kasterl (vorher dauerhaft leer bis zum Scrollen)
      await page.evaluate(() => {
        const w = window as unknown as { __frames: number[] };
        w.__frames = [];
        const loop = () => {
          const board = /WOCHE/.test(document.body.innerText) && !/ABLAGE/.test(document.body.innerText);
          const n = [...document.querySelectorAll('[data-itemid]')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight && r.width > 0; }).length;
          w.__frames.push(board ? n : -1);
          if (w.__frames.length < 60) requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      await ansicht(page, 'Wochenboard');
      await expect.poll(() => page.evaluate(() => (window as unknown as { __frames: number[] }).__frames.length)).toBeGreaterThanOrEqual(60);
      const frames = (await page.evaluate(() => (window as unknown as { __frames: number[] }).__frames)).filter((n) => n >= 0);
      expect(frames.length).toBeGreaterThan(0);
      expect(frames.filter((n) => n === 0)).toHaveLength(0);
      expect(await visibleCards()).toBeGreaterThan(0);
      await expect(await onScreen(page.getByText(CURRENT_WEEK, { exact: true }))).toBeVisible();
    }
  });

  test('Mausrad, dann Ziehen und Ablegen: das Board bleibt, wo es ist (kein Zurückschnappen auf die aktuelle Woche)', async ({ page }) => {
    // Vorher zählte das Mausrad im Web nicht als Nutzer-Scroll: der Start-Anker griff beim Heben wieder (gemessen 4560 → 3840 px)
    const scrollNode = () =>
      page.evaluate(() => {
        const nodes = [...document.querySelectorAll('div')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /(auto|scroll)/.test(getComputedStyle(e).overflowY));
        nodes.sort((a, b) => b.scrollHeight - a.scrollHeight);
        (window as unknown as { __sc: Element }).__sc = nodes[0];
        return nodes.length;
      });
    const scrollTop = () => page.evaluate(() => Math.round((window as unknown as { __sc: Element }).__sc.scrollTop));
    expect(await scrollNode()).toBeGreaterThan(0);
    await page.mouse.move(700, 500);
    for (let i = 0; i < 4; i++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(60);
    }
    await expect.poll(scrollTop).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const before = await scrollTop();
    const card = await onScreen(page.locator('[data-itemid]'), { inset: { top: 200, bottom: 140 } });
    const from = await centerOf(card);
    const name = await columnOf(page, card);
    const next = SEED_COLUMNS[SEED_COLUMNS.indexOf(name as (typeof SEED_COLUMNS)[number]) + 1] ?? SEED_COLUMNS[0];
    const to = { x: (await centerOf(columnHeader(page, next))).x, y: from.y };
    const during: number[] = [];
    await mouseDrag(page, from, to, { during: async () => void during.push(await scrollTop()) });
    await page.waitForTimeout(800);
    expect(during[0], 'während des Ziehens').toBe(before);
    expect(await scrollTop(), 'nach dem Ablegen').toBe(before);
  });

  test('Maus-Drag in die Nachbarspalte: Toast mit „Rückgängig“, Strg+Z stellt zurück', async ({ page }) => {
    const { card } = await currentWeekCard(page, 1);
    expect(await columnOf(page, card)).toBe(SEED_COLUMNS[0]);
    const from = await centerOf(card);
    const fromHead = await centerOf(columnHeader(page, SEED_COLUMNS[0]));
    const toHead = await centerOf(columnHeader(page, SEED_COLUMNS[1]));
    await mouseDrag(page, from, { x: from.x + (toHead.x - fromHead.x), y: from.y + 10 });

    const toast = page.getByRole('alert');
    await expect(toast).toContainText('Umkategorisiert');
    await expect(toast).toContainText('Rückgängig');
    await expect.poll(() => columnOf(page, card), { message: 'Kasterl liegt nach dem Drop in der Nachbarspalte' }).toBe(SEED_COLUMNS[1]);

    await page.keyboard.press('Control+z');
    await expect(toast).toContainText('Rückgängig: Umkategorisiert');
    await expect.poll(() => columnOf(page, card), { message: 'Strg+Z legt das Kasterl zurück' }).toBe(SEED_COLUMNS[0]);
    await expectBoardAddress(page);
  });

  test('Esc schließt den offenen Inspector – nach dem Klick erst das zweite Esc (r12s/p10: das erste beendet die Titelbearbeitung im Kasterl)', async ({ page }) => {
    const { card } = await currentWeekCard(page, 2);
    await card.click();
    await expect(inspectorClose(page)).toBeVisible();
    await expect(card.locator('textarea')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card.locator('textarea')).toHaveCount(0);
    await expect(inspectorClose(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(inspectorClose(page)).toHaveCount(0);
    await expectBoardAddress(page);
  });

  test('Tastaturkürzel (Esc, H, Strg+Shift+Pfeil) ändern die Adresse nicht', async ({ page }) => {
    // column 1: at 1440 its title opens in the card, at 1024 (the overlay lies over the column) in the details' title (r12s/p10)
    const { id, card } = await currentWeekCard(page, 1);
    await card.click();
    await expect(inspectorClose(page)).toBeVisible();
    await expectBoardAddress(page);
    // r12s/p10: the click opened the title – Esc ends that edit and hands the focus to the card, the keys then act on it (Robin
    // N024; P10-B1: also when the edit ran in the details' title)
    await expect(titleEdit(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(titleEdit(page)).toHaveCount(0);
    expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid), 'Fokus nach Klick und Esc').toBe(id);

    await page.keyboard.press('Control+Shift+ArrowDown');
    await expect(page.getByRole('alert')).toContainText(/In KW \d+ verschoben/);
    await expectBoardAddress(page);

    await page.keyboard.press('h');
    // r13-u13: der Name von „Ansicht ▾“ trägt den Zustand in beiden Breiten (vorher „1 Spalte ausgeblendet, Liste öffnen“)
    await expect(page.getByRole('button', { name: 'Ansicht – 1 Spalte ausgeblendet' })).toBeVisible();
    await expectBoardAddress(page);

    await page.keyboard.press('Escape');
    await expect(inspectorClose(page)).toHaveCount(0);
    await expectBoardAddress(page);
  });

  // r12s/p10 (Robin N024): der Klick öffnet den Titel (Strg+Shift+Pfeil markiert dort wortweise) – im Kasterl, bei 1024 für
  // Spalte 1 im Titel der Details (das Overlay liegt über ihr); Esc beendet die Bearbeitung und gibt den Fokus an den
  // Kasterl-Wrapper mit data-itemid (einziger Tab-Halt je Kasterl) – die Kürzel greifen (P10-B1: an beiden Orten).
  for (const col of [1, 2]) {
    test(`Strg+Shift+Pfeil verschiebt das Kasterl nach Klick und Esc, Spalte ${col} (Plan §6.7 Nr. 4, r12s/p10)`, async ({ page }) => {
      const { id, card } = await currentWeekCard(page, col);
      await card.click();
      await expect(inspectorClose(page)).toBeVisible();
      await expect(titleEdit(page)).toBeFocused();
      await page.keyboard.press('Escape');
      expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset?.itemid), 'Fokus nach Klick und Esc').toBe(id);
      await page.keyboard.press('Control+Shift+ArrowDown');
      await expect(page.getByRole('alert')).toContainText(/In KW \d+ verschoben/, { timeout: 3000 });
    });
  }

  test('genau ein Tab-Halt je Kasterl, mit Rolle und Namen', async ({ page }) => {
    const { card } = await currentWeekCard(page, 2);
    await expect(card).toHaveAttribute('role', 'button');
    await expect(card).toHaveAttribute('tabindex', '0');
    await expect(card).toHaveAttribute('aria-label', /.+/);
    // innerhalb des Kasterls kein weiteres fokussierbares Element (auch kein tabindex="-1", das per Klick Fokus zöge)
    await expect(card.locator('[tabindex], [role="button"]')).toHaveCount(0);
  });

  test('Klick auf ein Kasterl schreibt ?item=<id> in die Adresse (Plan §6.5)', { tag: '@smoke' }, async ({ page }) => {
    const { id, card } = await currentWeekCard(page, 1);
    await card.click();
    await expect(inspectorClose(page)).toBeVisible();
    await expectAddress(page, `/?item=${id}`, { timeout: 3000 });
  });
});

// nur 1024–1327 px – r14-sl1 (E19, L-78): die Details stehen neben dem Board (die Hülle data-side="details"), kein Overlay mehr
// (überholt: „Board am Tablet (Inspector als Overlay)“, Runde 11 D11)
const openHull = (page: Page) => page.locator('[data-tabscene="active"] [data-side="details"][data-sidestate="open"]');
test.describe('Board am Tablet (Inspector neben dem Board)', { tag: ['@tablet', '@board', '@details'] }, () => {
  test('Klick auf ein Kasterl öffnet den Inspector neben dem Board, Schließen räumt ihn weg', async ({ page }) => {
    await gotoReady(page, '/');
    const { card } = await currentWeekCard(page, 3);
    await card.click();
    await expect(openHull(page)).toBeAttached();
    await expect(page.locator('[data-overlay="details"]'), 'kein Overlay über dem Board').toHaveCount(0);
    await expect(inspectorClose(page)).toBeVisible();
    // r12s/p10: the first Esc ends the title edit the click opened in the card, the second clears the selection (wie „Schließen“)
    await page.keyboard.press('Escape');
    await expect(openHull(page)).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(openHull(page)).toHaveCount(0);
    await expect(inspectorClose(page)).toHaveCount(0);
    await expectAddress(page, '/');
  });

  test('?item= öffnet die Details neben dem Board, Schließen entfernt ?item ganz aus der Adresse', async ({ page }) => {
    await gotoReady(page, `/?item=${SEED_ITEM}`);
    await expect(openHull(page)).toBeAttached();
    await expect(inspectorClose(page)).toBeVisible();
    await page.keyboard.press('Escape'); // Esc hebt die Auswahl auf (wie „Schließen“, r12s/p08)
    await expect(inspectorClose(page)).toHaveCount(0);
    // kein leeres „?item=“ – der Parameter verschwindet ganz
    await expectAddress(page, '/');
  });
});

// Design-Runde 7: Rechtsklick-Menü, Titel per Doppelklick direkt im Kasterl, Entf löscht, Spaltenkopf-Menü
test.describe('Board: Element-Bedienung mit der Maus', { tag: ['@desktop', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await gotoReady(page, '/');
  });

  test('Rechtsklick → Löschen entfernt das Kasterl, Strg+Z holt es zurück', async ({ page }) => {
    const { id, card } = await currentWeekCard(page, 1);
    await card.click({ button: 'right' });
    const menu = page.getByRole('menu').first();
    await expect(menu).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Titel bearbeiten' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Löschen' }).click();
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
    await page.keyboard.press('Control+z');
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveCount(1);
  });

  test('ein Klick bearbeitet den Titel im Kasterl (r12s/p10, Robin N024; vorher Doppelklick): Enter speichert, Esc verwirft, die Adresse bleibt', async ({ page }) => {
    const { id, card } = await currentWeekCard(page, 2);
    const title = (await card.getAttribute('aria-label'))!.split(',')[0];
    // one click opens the title with the caret at the end (a double click now marks the word under the pointer, r12-p10.spec)
    await card.click();
    const input = page.getByRole('textbox', { name: 'Titel bearbeiten' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(title);
    await page.keyboard.type(' neu');
    await page.keyboard.press('Enter');
    await expect(input).toHaveCount(0);
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveAttribute('aria-label', new RegExp(`^${title} neu,`));
    await expectBoardAddress(page);
    await page.locator(`[data-itemid="${id}"]`).click();
    await expect(input).toBeFocused();
    await page.keyboard.type(' verworfen');
    await page.keyboard.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveAttribute('aria-label', new RegExp(`^${title} neu,`));
  });

  test('Entf löscht das ausgewählte Kasterl – nach Esc (r12s/p10: der Klick öffnet den Titel, Esc beendet ihn und gibt den Fokus ans Kasterl)', async ({ page }) => {
    const { id, card } = await currentWeekCard(page, 3);
    await card.click();
    await expect(inspectorClose(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(card.locator('textarea')).toHaveCount(0);
    await page.keyboard.press('Delete');
    // r13-u4 (U-E9): Entf asks at the card or block, the second Entf confirms
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await page.keyboard.press('Delete');
    await expect(page.locator(`[data-itemid="${id}"]`)).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Element gelöscht');
  });

  test('Rechtsklick auf einen Spaltenkopf blendet nicht sofort aus, sondern öffnet das Spalten-Menü', async ({ page }) => {
    await columnHeader(page, 'Medizin').click({ button: 'right', position: { x: 60, y: 20 } });
    await expect(page.getByRole('menuitem', { name: 'Spalte ausblenden' })).toBeVisible();
    await expect(columnHeader(page, 'Medizin')).toBeVisible();
    await page.getByRole('menuitem', { name: 'Spalte ausblenden' }).click();
    await expect(columnHeader(page, 'Medizin')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ansicht – 1 Spalte ausgeblendet' })).toBeVisible();
  });
});
