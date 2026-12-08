// r13-g8 (Robin N082 V387: „in wochenboard aufgabe und termin postiotonierung im seitenmenü total hässlich.“; N095 V409 Frage 2
// „In die Kopfzeile (Empfehlung)“; Auftrag runde13-gestaltung, Paket G8, G8-E1 to E4): the details' head carries what the item is
// and what removes it – „Aufgabe · Termin“ in front where the eyebrow „Element“ stood, free space, Löschen, on the phone's route of
// a pinboard card „Kartenmenü“, Schließen. The title row is Titel · Erledigt (a task) or the quiet calendar sign (an appointment) at
// the content's edge; the sign keeps the title's width when the kind changes (G8-E2, U-E10). One place for the kind, also at a
// recurrence: the head's switch asks W-E6 there, the section „Wiederholen“ has no switch of its own (G8-E3).
// Checked: desktop 1440 × 900 (mouse; the panel in-flow on the right), iPad portrait 820 × 1180 (touch; the overlay), the phone
// 390 × 844 (touch; the route item/[id], with and without the card menu).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, onScreen, SEED_COLUMNS, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const headOf = (d: Locator): Locator => d.locator('[data-detailshead]');
const switchOf = (d: Locator): Locator => d.locator('[data-kindswitch]');
const binOf = (d: Locator): Locator => d.getByRole('button', { name: 'Element löschen', exact: true });
const closeOf = (d: Locator): Locator => d.getByRole('button', { name: 'Schließen', exact: true });
const question = (page: Page): Locator => page.getByRole('alertdialog');
const toast = (page: Page): Locator => page.getByRole('alert');
const ask = (page: Page): Locator => page.locator('[data-recurrenceask]');
const topbarUndo = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });

const TASK = 'g8-task';
const DONE = 'g8-done';
/** Routines rt-1 to rt-3 (daily since 14 September) on a small seed; today is Friday 9 October, KW 41. */
const ROUTINES = '/?seed=42&weeks=6&cols=2&perCell=3&routines=3';
const ROUTINE_WEEK = 'rt-1~2026-W41';

interface StoredItem {
  id: string;
  kind?: string;
  doneAt?: number;
  recurrenceId?: string;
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
const stored = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id);

/** Puts records into a store of the database (the app reads them on its next start). */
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

/** Two items of their own in KW 41, first column, without a day: an open task and a done one. */
async function seed(page: Page): Promise<void> {
  await gotoReady(page, '/');
  const columns = (await readStore<{ id: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
  const at = Date.now();
  const base = { columnId: columns[0].id, week: '2026-W41', createdAt: at, updatedAt: at };
  await putRecords(page, 'items', [
    { ...base, id: TASK, title: 'Zahnarzt anrufen', sortKey: 'a0' },
    { ...base, id: DONE, title: 'Rechnung zahlen', sortKey: 'a1', doneAt: at - 60_000 },
  ]);
  await page.reload();
  await page.waitForFunction(() => /KW \d+/.test(document.body?.innerText ?? ''), null, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** The details of an item over the address (board ≥ 768: panel or overlay), standing open (the document section is ready). */
async function openDetails(page: Page, id: string): Promise<Locator> {
  await gotoReady(page, `/?item=${id}`);
  const d = details(page);
  await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
  return d;
}

/** The title's box in the title row (Titel · Erledigt or the sign): the row's first child. */
const titleWidth = (d: Locator): Promise<number> => d.locator('[data-titlerow]').evaluate((row) => (row.firstElementChild as HTMLElement).getBoundingClientRect().width);

/** Centre of the done checkbox's drawn circle (its ring), not of its hit area. */
async function ringBox(d: Locator): Promise<{ x: number; y: number; width: number; height: number }> {
  return d.getByRole('checkbox', { name: 'Erledigt', exact: true }).evaluate((el) => {
    const ring = [...el.querySelectorAll<HTMLElement>('div')].find((x) => parseFloat(getComputedStyle(x).borderTopWidth) > 0) ?? (el as HTMLElement);
    const r = ring.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });
}

/** Every button in the head: its box, its name (segments, bin, card menu, close). */
async function headButtons(d: Locator): Promise<{ name: string; x: number; y: number; width: number; height: number }[]> {
  return headOf(d).evaluate((head) =>
    [...head.querySelectorAll<HTMLElement>('[role="button"]')].map((b) => {
      const r = b.getBoundingClientRect();
      return { name: b.getAttribute('aria-label') ?? (b.textContent ?? '').trim(), x: r.left, y: r.top, width: r.width, height: r.height };
    }),
  );
}

/**
 * The head's buttons lie side by side without overlapping, each at least `min` × `min` px, wholly inside the window and the head.
 * `switchMin` (r13-gk2, N187, SPEZ §4.1): the segments of „Aufgabe | Termin“ with the mouse – the small size of the one switch
 * recipe is 28 px high (before 32); at the touch they are full 44-px cells like every button.
 */
async function expectHeadFits(page: Page, d: Locator, min: number, names: string[], switchMin: number = min): Promise<void> {
  const buttons = await headButtons(d);
  expect(buttons.map((b) => b.name), 'the head’s buttons in their order').toEqual(names);
  const head = await boxOf(headOf(d));
  const vw = page.viewportSize()!.width;
  for (const b of buttons) {
    const least = b.name === 'Aufgabe' || b.name === 'Termin' ? switchMin : min;
    expect(Math.min(b.width, b.height), `${b.name}: ≥ ${least} px`).toBeGreaterThanOrEqual(least - 0.5);
    expect(b.x, `${b.name}: in the window`).toBeGreaterThanOrEqual(-0.5);
    expect(b.x + b.width, `${b.name}: in the window`).toBeLessThanOrEqual(vw + 0.5);
    expect(b.y, `${b.name}: in the head`).toBeGreaterThanOrEqual(head.y - 0.5);
    expect(b.y + b.height, `${b.name}: in the head`).toBeLessThanOrEqual(head.y + head.height + 0.5);
  }
  for (let i = 1; i < buttons.length; i++) expect(buttons[i].x, `${buttons[i].name} right of ${buttons[i - 1].name}, no overlap`).toBeGreaterThanOrEqual(buttons[i - 1].x + buttons[i - 1].width - 0.5);
}

/** A picture of the head and the title row (the changed place). */
async function shotHead(page: Page, d: Locator, name: string): Promise<void> {
  const p = await boxOf(d);
  const row = await boxOf(d.locator('[data-titlerow]'));
  await page.screenshot({ path: test.info().outputPath(name), clip: { x: Math.max(0, p.x - 8), y: Math.max(0, p.y - 4), width: Math.min(p.width + 8, page.viewportSize()!.width - Math.max(0, p.x - 8)), height: row.y + row.height + 52 - Math.max(0, p.y - 4) } });
}

test.describe('r13-g8: Kopf der Details, Maus 1440', { tag: ['@desktop', '@details'] }, () => {
  test('the switch stands in the head (not below the columns), the word „Element“ is gone; Aufgabe → Termin is one undo entry and keeps the title width; K works as before', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, TASK);
    const p = await boxOf(d);
    const head = headOf(d);
    const sw = switchOf(d);
    await expect(sw).toHaveCount(1);
    await expect(head.locator('[data-kindswitch]')).toHaveCount(1);
    await expect(sw).toHaveAttribute('role', 'group');
    await expect(sw).toHaveAttribute('aria-label', 'Aufgabe oder Termin');
    await expect(sw).toHaveAttribute('title', 'Aufgabe oder Termin (Taste K)');
    await expect(d.getByText('ELEMENT', { exact: true }), 'no eyebrow „Element“ any more').toHaveCount(0);
    const s = await boxOf(sw);
    expect(s.y - p.y, 'its top within the first 48 px').toBeLessThan(48);
    expect(s.y + s.height - p.y, 'wholly in the head').toBeLessThanOrEqual(48);
    expect(s.x - p.x, 'at the content’s left edge').toBeLessThanOrEqual(17.5);
    // above the column chips (no longer below them)
    let chipsTop = Infinity;
    for (const name of SEED_COLUMNS) chipsTop = Math.min(chipsTop, (await boxOf(d.getByRole('button', { name, exact: true }))).y);
    expect(s.y + s.height, 'above the column chips').toBeLessThan(chipsTop);
    // the head: switch · free space · Löschen · Schließen; the bin is not in the title row any more (r14-sl1, L-78: the stage switch
    // „Leiste breiter“ left of the bin)
    await expectHeadFits(page, d, 32, ['Aufgabe', 'Termin', 'Leiste breiter', 'Element löschen', 'Schließen'], 28);
    await expect(head.getByRole('button', { name: 'Element löschen', exact: true })).toHaveCount(1);
    await expect(d.locator('[data-titlerow] [aria-label="Element löschen"]')).toHaveCount(0);
    const bin = await boxOf(binOf(d));
    const x = await boxOf(closeOf(d));
    expect(bin.x - (s.x + s.width), 'free space between the switch and the bin').toBeGreaterThanOrEqual(8);
    expect(Math.abs(bin.y + bin.height / 2 - (x.y + x.height / 2)), 'bin and close on one line').toBeLessThanOrEqual(1);
    expect(Math.abs(bin.width - 32), 'the bin 32 px with the mouse').toBeLessThanOrEqual(0.5);
    expect(Math.abs(x.width - 32), '„Schließen“ 32 px with the mouse').toBeLessThanOrEqual(0.5);
    // the done circle at the content's edge, the X's centre over the circle's
    const ring = await ringBox(d);
    expect(Math.abs(ring.x + ring.width - (p.x + p.width - 16)), 'the done circle at the content’s right edge').toBeLessThanOrEqual(1.5);
    expect(Math.abs(x.x + x.width / 2 - (ring.x + ring.width / 2)), 'the X over the done circle').toBeLessThanOrEqual(1);
    await shotHead(page, d, 'kopf-1440-aufgabe.png');

    // Aufgabe → Termin: quiet (no toast), the sign keeps the title's width, one undo entry takes it back
    const before = await titleWidth(d);
    await sw.getByRole('button', { name: 'Termin', exact: true }).click();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    await expect(sw.getByRole('button', { name: 'Termin', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(d.getByRole('checkbox', { name: 'Erledigt', exact: true })).toHaveCount(0);
    await expect(toast(page)).toHaveCount(0);
    expect(Math.abs((await titleWidth(d)) - before), 'the title keeps its width').toBeLessThanOrEqual(1);
    await shotHead(page, d, 'kopf-1440-termin.png');
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Als Termin (Wochenboard)');
    await topbarUndo(page).click();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBeUndefined();
    await expect(sw.getByRole('button', { name: 'Aufgabe', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(Math.abs((await titleWidth(d)) - before), 'the title keeps its width').toBeLessThanOrEqual(1);

    // K on the chosen card as before (the switch in the head follows). r13-ab (L-78): since r13-gk3 the bar is 57 px and the column
    // heads end at 101 px – the week's first card starts at 110 px, so the inset below the heads is 100 (before 120: off screen)
    const card = await onScreen(page.locator(`${SCENE} [data-itemid="${TASK}"][data-inline="1"]`), { inset: { top: 100, bottom: 120 } });
    await card.focus();
    await page.keyboard.press('k');
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    await expect(sw.getByRole('button', { name: 'Termin', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('k');
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBeUndefined();
    await expect(sw.getByRole('button', { name: 'Aufgabe', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a done task made an appointment in the head: the check goes with it and the toast says so', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, DONE);
    await switchOf(d).getByRole('button', { name: 'Termin', exact: true }).click();
    await expect(toast(page)).toContainText('Als Termin – nicht mehr erledigt');
    await expect.poll(async () => (await stored(page, DONE))?.kind).toBe('event');
    expect((await stored(page, DONE))?.doneAt).toBeUndefined();
  });

  // r14-ru (E30; Robin N237 to VARIANTEN-2 question 3 – V293 overruled for a single element; L-78): the bin of a single item deletes
  // at once, „Rückgängig“ takes it back; the question's form is checked at a week item of a series (the next case), where the bin
  // still asks. Überholt: „the bin in the head asks“ at every item.
  test('the bin in the head deletes a single item without a question, „Rückgängig“ brings it back; Entf on the card asks and a second Entf confirms as before', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, TASK);
    await expect(binOf(d), 'no dialog behind the bin of a single item').not.toHaveAttribute('aria-haspopup', 'dialog');
    await binOf(d).click();
    await expect.poll(() => stored(page, TASK)).toBeUndefined();
    await expect(question(page), 'no question (E30)').toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).click();
    await expect.poll(() => stored(page, TASK)).toBeDefined();
    // Entf on the chosen card: asks at the card, the second Entf deletes (r13-u4, unchanged); inset 100 below the heads (r13-ab, L-78)
    const card = await onScreen(page.locator(`${SCENE} [data-itemid="${TASK}"][data-inline="1"]`), { inset: { top: 100, bottom: 120 } });
    await card.focus();
    await page.keyboard.press('Delete');
    await expect(page.locator('[data-confirm="item"]')).toBeVisible();
    await expect(page.locator('[data-confirm="item"]').getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    await page.keyboard.press('Delete');
    await expect.poll(() => stored(page, TASK)).toBeUndefined();
  });

  // r14-ru (E30, L-78): the question of the bin – now only at a week item of a series – keeps its form (G8, fs8)
  test('a week item of a series: the bin in the head asks („Abbrechen“ has the focus, right-aligned below the bin, held 8 px inside the window where that does not fit); Esc keeps the item and gives the focus back to the bin', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    await expect.poll(() => stored(page, ROUTINE_WEEK), { timeout: 30_000 }).toBeDefined();
    const d = await openDetails(page, ROUTINE_WEEK);
    await expect(binOf(d)).toHaveAttribute('aria-haspopup', 'dialog');
    await binOf(d).click();
    await expect(question(page)).toHaveAccessibleName(/^„.+“ löschen\?$/);
    await expect(question(page).getByRole('button', { name: 'Abbrechen' })).toBeFocused();
    const b = await boxOf(binOf(d));
    const q = await boxOf(question(page));
    const vh = page.viewportSize()!.height;
    expect(q.y, 'below the bin').toBeGreaterThanOrEqual(b.y + b.height - 0.5);
    expect(q.y - (b.y + b.height), 'right below the bin').toBeLessThanOrEqual(12);
    expect(q.x + q.width, 'in the window').toBeLessThanOrEqual(page.viewportSize()!.width - 7.5);
    expect(q.x, 'in the window').toBeGreaterThanOrEqual(7.5);
    // right-aligned with the bin; where that would leave the window, kept 8 px inside it (placeMenuAtAnchor) – r13-kl1: the
    // board's details stand on the left by default, the bin near the window's left edge
    const rightAligned = b.x + b.width - q.width;
    if (b.x + b.width <= page.viewportSize()!.width - 8 && rightAligned >= 8) expect(Math.abs(q.x + q.width - (b.x + b.width)), 'right-aligned with the bin').toBeLessThanOrEqual(1);
    if (rightAligned < 8) expect(Math.abs(q.x - 8), 'kept 8 px inside the window’s left edge').toBeLessThanOrEqual(1);
    const clipX = Math.max(0, q.x - 16);
    await page.screenshot({ path: test.info().outputPath('frage-1440.png'), clip: { x: clipX, y: b.y - 8, width: Math.min(Math.max(q.x + q.width, b.x + b.width) + 16 - clipX, 1440 - clipX), height: Math.min(q.y + q.height + 16, vh) - (b.y - 8) } });
    await page.keyboard.press('Escape');
    await expect(question(page)).toHaveCount(0);
    await expect(binOf(d)).toBeFocused();
    expect(await stored(page, ROUTINE_WEEK)).toBeDefined();
  });

  test('a recurrence: the switch in the head asks „Nur … · Ab hier · Ganze Routine“, Esc keeps it; „Ganze Routine“ makes the series appointments; „Wiederholen“ has no switch', async ({ page }) => {
    await gotoReady(page, ROUTINES);
    await expect.poll(async () => (await readStore<StoredItem>(page, 'items')).filter((i) => i.recurrenceId === 'rt-1').length).toBeGreaterThan(0);
    const c = page.locator(`${SCENE} [data-itemid="${ROUTINE_WEEK}"]`);
    await c.locator('[data-cardtitle]').click();
    await page.keyboard.press('Escape');
    const d = details(page);
    await expect(d).toHaveAttribute('data-detailsitem', ROUTINE_WEEK);
    // the panel stands open (the document section is ready after the glide)
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    await expect(d.locator('[data-repeatsummary]')).toBeVisible();
    await expect(d.locator('[data-repeat] [data-kindswitch]'), '„Wiederholen“ shows no switch').toHaveCount(0);
    await expect(switchOf(d)).toHaveCount(1);
    await expect(headOf(d).locator('[data-kindswitch]')).toHaveCount(1);
    await shotHead(page, d, 'kopf-1440-routine.png');
    const sw = switchOf(d);
    await sw.getByRole('button', { name: 'Termin', exact: true }).click();
    await expect(ask(page)).toHaveCount(1);
    await expect(ask(page).getByRole('radio')).toHaveCount(3);
    await expect(ask(page).locator('[data-choice="fromHere"]')).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');
    await expect(ask(page)).toHaveCount(0);
    expect((await stored(page, ROUTINE_WEEK))?.kind).toBeUndefined();
    await expect(sw.getByRole('button', { name: 'Aufgabe', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await sw.getByRole('button', { name: 'Termin', exact: true }).click();
    await ask(page).locator('[data-choice="whole"]').click();
    await ask(page).getByRole('button', { name: 'Übernehmen' }).click();
    await expect(ask(page)).toHaveCount(0);
    await expect.poll(async () => (await stored(page, ROUTINE_WEEK))?.kind).toBe('event');
    await expect(sw.getByRole('button', { name: 'Termin', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
});

// r14-sl1 (E19, L-78): at 820 the board's details stand beside it (überholt: the overlay); the head carries the stage switch too
test.describe('r13-g8: Kopf der Details, iPad hoch 820 (Touch, neben dem Board)', { tag: ['@ipad', '@details'] }, () => {
  // r14-ru (E30, L-78): the bin of a single item deletes at once (überholt: „the bin asks“); the question by finger with its 44-px
  // buttons is a series item's now (r12-fs-details.spec.ts, „Details-Leiste am iPad hoch 820“)
  test('the switch, the stage switch, the bin and „Schließen“ in the panel’s head, each ≥ 44 × 44 px without overlap; a tap on „Termin“ keeps the title width; the bin deletes without a question, „Rückgängig“ brings it back', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, TASK);
    const p = await boxOf(d);
    const s = await boxOf(switchOf(d));
    expect(s.y - p.y, 'its top within the first 48 px').toBeLessThan(48);
    await expectHeadFits(page, d, 44, ['Aufgabe', 'Termin', 'Leiste breiter', 'Element löschen', 'Schließen']);
    await expect(switchOf(d)).not.toHaveAttribute('title', /Taste K/);
    await shotHead(page, d, 'kopf-820-aufgabe.png');
    const before = await titleWidth(d);
    await switchOf(d).getByRole('button', { name: 'Termin', exact: true }).tap();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    expect(Math.abs((await titleWidth(d)) - before), 'the title keeps its width').toBeLessThanOrEqual(1);
    await shotHead(page, d, 'kopf-820-termin.png');
    await binOf(d).tap();
    await expect.poll(() => stored(page, TASK)).toBeUndefined();
    await expect(question(page), 'no question (E30)').toHaveCount(0);
    await toast(page).getByRole('button', { name: 'Rückgängig' }).tap();
    await expect.poll(() => stored(page, TASK)).toBeDefined();
  });
});

test.describe('r13-g8: Kopf der Details-Seite am Handy 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('the route’s head: switch, bin and „Schließen“ side by side, each ≥ 44 × 44 px, in the window; „Termin“ by finger keeps the title width', async ({ page }) => {
    await seed(page);
    await gotoReady(page, `/item/${TASK}`);
    const d = details(page);
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's opening window (D12)
    const p = await boxOf(d);
    expect((await boxOf(switchOf(d))).y - p.y, 'its top within the first 48 px').toBeLessThan(48);
    await expectHeadFits(page, d, 44, ['Aufgabe', 'Termin', 'Element löschen', 'Schließen']);
    await shotHead(page, d, 'kopf-390-aufgabe.png');
    const before = await titleWidth(d);
    await switchOf(d).getByRole('button', { name: 'Termin', exact: true }).tap();
    await expect.poll(async () => (await stored(page, TASK))?.kind).toBe('event');
    expect(Math.abs((await titleWidth(d)) - before), 'the title keeps its width').toBeLessThanOrEqual(1);
  });

  test('a pinboard card’s route: the head holds switch, bin, „Kartenmenü“ and „Schließen“ without overlap, each ≥ 44 × 44 px; the card menu opens', async ({ page }) => {
    await gotoReady(page, '/');
    const cards = await readStore<{ id: string; kind: string; refId: string }>(page, 'canvas_cards');
    const items = new Set((await readStore<StoredItem>(page, 'items')).map((i) => i.id));
    const card = cards.find((c) => c.kind === 'item' && items.has(c.refId));
    expect(card, 'an item card of the seed').toBeDefined();
    await gotoReady(page, `/item/${encodeURIComponent(card!.refId)}?card=${encodeURIComponent(card!.id)}`);
    const d = details(page);
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's opening window (D12)
    await expectHeadFits(page, d, 44, ['Aufgabe', 'Termin', 'Element löschen', 'Kartenmenü', 'Schließen']);
    await shotHead(page, d, 'kopf-390-karte.png');
    await d.getByRole('button', { name: 'Kartenmenü' }).tap();
    await expect(page.getByRole('menu', { name: /^Karte: / })).toBeVisible();
  });
});
