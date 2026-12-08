// Kurznotiz für die ganze Wiederholung (r13-g24; Auftrag runde13-los-m, Paket G24, G24-E1 to E7; Robin N098 V434 „hier muss auch
// bei wh syncing ermöglicht werden wenn man das will“). The series' note lives on its first section only; a week item shows its own
// note, else the series'. While writing the note of a week item the switch „Für alle Wochen“ stands under the field (off by
// default, on when the note shown is the series'); on, the text becomes the series' note and the week's own goes; switched on while
// other weeks have their own, the app asks „n Wochen haben eine eigene Notiz“ with „Behalten“ (default) and „Ersetzen“. At rest a
// series' note has `Repeat` before it. Each take-over is one undo entry. A routine day of the calendar shows the note of its week.
// Checked: desktop 1440 × 900 (board, details, calendar's detail card, routine days, render window), the phone 390 × 844 and the
// iPad 820 × 1180 (touch: the switch's target, readable). Test data: `?seed=42&weeks=6&cols=2&perCell=3` (today Friday 2026-10-09,
// KW 41); the scene puts its own series into the database (week items come from the app's plan after the load).

import type { Locator, Page } from '@playwright/test';

import { notePreview, SERIES_NOTE_HINT } from '../../src/core/domain/shortNote';
import { boxOf, expect, gotoReady, onScreen, SEED_COLUMNS, test } from './fixtures';
import { expectLesbar, expectTouchZiel } from './lesbarkeit';

const SEED = '/?seed=42&weeks=6&cols=2&perCell=3';
const T = new Date('2026-10-09T10:00:00+02:00').getTime();
const SCENE = '[data-tabscene="active"]';
const CUR = `${SCENE} [data-calpage="current"]`;
const SWITCH = 'Für alle Wochen';

/** „Jede Woche (ohne festen Tag)“ in the first column: its week items A, B, C of KW 41 to 43. */
const SID = 'g24-r';
const A = `${SID}~2026-W41`;
const B = `${SID}~2026-W42`;
const C = `${SID}~2026-W43`;
/** Every Thursday (one day a week: a real item in the calendar, all-day). */
const THU = 'g24-do';
/** Monday, Wednesday, Friday: points – its days stand in the calendar as routine days. */
const PTS = 'g24-mmf';
const PLAIN = 'g24-plain';

const series = (id: string, title: string, extra: object = {}) => ({ id, seriesId: id, title, columnId: 'col-1', unit: 'week', every: 1, from: '2026-10-05', createdAt: T, updatedAt: T, ...extra });

interface Row {
  id: string;
  week?: string;
  note?: string;
  seriesId?: string;
  recurrenceId?: string;
  columnId?: string;
  from?: string;
}

/** All rows of an IndexedDB store of the app. */
async function stored(page: Page, store: 'items' | 'recurrences'): Promise<Row[]> {
  return page.evaluate(async (name) => {
    const db = await new Promise<IDBDatabase>((ok, bad) => {
      const req = indexedDB.open('boardy');
      req.onsuccess = () => ok(req.result);
      req.onerror = () => bad(req.error);
    });
    const all = await new Promise<Row[]>((ok) => {
      const r = db.transaction([name], 'readonly').objectStore(name).getAll();
      r.onsuccess = () => ok(r.result as Row[]);
    });
    db.close();
    return all;
  }, store);
}
const itemNote = async (page: Page, id: string) => (await stored(page, 'items')).find((i) => i.id === id)?.note;
const seriesNote = async (page: Page, sid: string) => (await stored(page, 'recurrences')).find((r) => r.id === sid)?.note;

/** Writes rows into stores (after `clear` of the stores named there); the app reads them on its next start. */
async function writeRows(page: Page, rows: { items?: object[]; recurrences?: object[] }, clear: readonly string[] = []): Promise<void> {
  await page.evaluate(
    ({ items, recurrences, wipe }) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'recurrences', 'recurrence_days'], 'readwrite');
          for (const name of wipe) tx.objectStore(name).clear();
          for (const r of items) tx.objectStore('items').put(r);
          for (const r of recurrences) tx.objectStore('recurrences').put(r);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { items: rows.items ?? [], recurrences: rows.recurrences ?? [], wipe: [...clear] },
  );
}

/**
 * The scene: the seed's items stay unless `clean`; our series and an ordinary item go into the database, the app loads again and
 * plans the week items (in an idle moment after the first render).
 */
async function scene(page: Page, opts: { clean?: boolean; recurrences?: object[]; url?: string } = {}): Promise<void> {
  await gotoReady(page, SEED);
  await writeRows(page, { recurrences: opts.recurrences ?? [series(SID, 'Yoga')], items: [{ id: PLAIN, title: 'Post holen', columnId: 'col-1', week: '2026-W41', sortKey: 'a9', createdAt: T, updatedAt: T }] }, opts.clean ? ['items', 'recurrences', 'recurrence_days'] : ['recurrences', 'recurrence_days']);
  await gotoReady(page, opts.url ?? '/');
  await expect.poll(async () => (await stored(page, 'items')).filter((i) => i.recurrenceId === SID).map((i) => i.id).sort().slice(0, 3), { timeout: 15_000 }).toEqual([A, B, C]);
}

const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const noteText = (d: Locator): Locator => d.locator('[data-notetext]');
const noteField = (d: Locator): Locator => d.getByRole('textbox', { name: 'Kurznotiz' });
const noteKind = (d: Locator): Locator => d.locator('[data-shortnote] [data-notekind]').first();
const switchIn = (d: Locator): Locator => d.getByRole('button', { name: SWITCH, exact: true });
const cardOf = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-itemid="${id}"][data-inline="1"]`);
const signIn = (scope: Locator): Locator => scope.locator('[data-notesign]');
const topbarUndo = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });
const toast = (page: Page): Locator => page.getByRole('alert');

/** The details of an item over the address, standing open (the document section is ready); `query` more of the address. */
async function openDetails(page: Page, id: string, query = ''): Promise<Locator> {
  await gotoReady(page, `/?item=${id}${query}`);
  const d = details(page);
  await expect(d).toHaveAttribute('data-detailsitem', id);
  await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
  return d;
}

/** Starts writing the note with a click on its text (at its end). */
async function write(d: Locator): Promise<Locator> {
  await noteText(d).click();
  const field = noteField(d);
  await expect(field).toBeFocused();
  await field.press('End');
  return field;
}

/**
 * The pointer onto an element where it stands, without Playwright's hover (that scrolls the element into view – in the calendar's
 * all-day row it scrolled the row sideways against the grid, and the next click missed its block).
 */
async function pointAt(page: Page, loc: Locator): Promise<void> {
  const b = await boxOf(loc);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
}

/** A picture of the changed place (test output; the record keeps a copy). */
async function shot(page: Page, loc: Locator, name: string): Promise<void> {
  const b = await boxOf(loc);
  const vp = page.viewportSize()!;
  const x = Math.max(0, b.x - 6);
  const y = Math.max(0, b.y - 6);
  await page.screenshot({ path: test.info().outputPath(name), clip: { x, y, width: Math.min(b.width + 12, vp.width - x), height: Math.min(b.height + 12, vp.height - y) } });
}

type Counts = Record<string, number>;
const startWindow = async (page: Page, label: string) => {
  await expect.poll(() => page.evaluate(() => typeof (window as unknown as { __appRenderWindow?: unknown }).__appRenderWindow)).toBe('object');
  expect(await page.evaluate((l) => (window as unknown as { __appRenderWindow: { start(l: string): boolean } }).__appRenderWindow.start(l), label)).toBe(true);
};
const stopWindow = (page: Page): Promise<Counts> => page.evaluate(() => (window as unknown as { __appRenderWindow: { stop(): Counts } }).__appRenderWindow.stop());

test.describe('notiz-der-reihe Maus: „Für alle Wochen“ in den Details', { tag: ['@desktop', '@details', '@board'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('A „Für alle Wochen“ → B und C zeigen sie (Zeichen in allen Wochen); B eigene (aus); C „an“ fragt, „Behalten“; je Schritt ein Rückgängig; Neuladen behält alles', async ({ page }) => {
    await scene(page);
    // 1. A: a new note, switched on – the series' note; A keeps none of its own
    let d = await openDetails(page, A);
    await expect(noteKind(d)).toHaveAttribute('data-notekind', 'own');
    await write(d);
    await expect(switchIn(d)).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.type('Matte mitnehmen');
    await switchIn(d).click();
    // the press ended nothing: the field keeps the focus and the text
    await expect(noteField(d)).toBeFocused();
    await expect(switchIn(d)).toHaveAttribute('aria-pressed', 'true');
    await expect(noteKind(d), 'the sign before the field follows the switch').toHaveAttribute('data-notekind', 'series');
    await shot(page, d.locator('[data-shortnote]'), 'details-schalter-an.png');
    await page.keyboard.press('Enter');
    await expect.poll(() => seriesNote(page, SID)).toBe('Matte mitnehmen');
    expect(await itemNote(page, A)).toBeUndefined();
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Kurznotiz für alle Wochen (Wochenboard)');
    await expect(noteKind(d)).toHaveAttribute('data-notekind', 'series');
    await expect(noteKind(d)).toHaveAttribute('title', SERIES_NOTE_HINT);
    // the case G31 handed on: the sign in every week (A, B, C), the tooltip says whose note it is
    for (const id of [A, B, C]) await expect(signIn(cardOf(page, id)), `${id}: Zeichen`).toHaveCount(1);
    const bCard = await onScreen(cardOf(page, B), { inset: { top: 80, bottom: 40 } });
    await expect(bCard).toHaveAttribute('aria-label', /mit Kurznotiz$/);
    const s = await boxOf(signIn(bCard));
    await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
    await expect(signIn(bCard)).toHaveAttribute('title', `${SERIES_NOTE_HINT}: ${notePreview('Matte mitnehmen')}`);
    await page.mouse.move(5, 5);
    // 2. B: its own note (switched off) – B its own, A and C the series'
    d = await openDetails(page, B);
    await expect(noteText(d)).toHaveText('Matte mitnehmen');
    await expect(noteKind(d)).toHaveAttribute('data-notekind', 'series');
    await write(d);
    await expect(switchIn(d)).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Nur B: Halle 2');
    await switchIn(d).click();
    await expect(switchIn(d)).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Enter');
    await expect.poll(() => itemNote(page, B)).toBe('Nur B: Halle 2');
    expect(await seriesNote(page, SID)).toBe('Matte mitnehmen');
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Notiz geändert (Wochenboard)');
    await expect(noteKind(d)).toHaveAttribute('data-notekind', 'own');
    // 3. C: on (the series' note shown) – the question names B; „Behalten“: A follows, B keeps its own
    d = await openDetails(page, C);
    await write(d);
    await expect(switchIn(d)).toHaveAttribute('aria-pressed', 'true');
    const ask = d.locator('[data-noteask]');
    await expect(ask).toContainText('1 Woche hat eine eigene Notiz:');
    await expect(ask.getByRole('button', { name: 'Eigene Notizen behalten' })).toHaveAttribute('aria-pressed', 'true');
    await expect(ask.getByRole('button', { name: 'Eigene Notizen ersetzen' })).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.type(' und Handtuch');
    await shot(page, d.locator('[data-shortnote]'), 'details-frage.png');
    await ask.getByRole('button', { name: 'Eigene Notizen behalten' }).click();
    await expect(noteField(d)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => seriesNote(page, SID)).toBe('Matte mitnehmen und Handtuch');
    expect(await itemNote(page, B)).toBe('Nur B: Halle 2');
    expect(await itemNote(page, C)).toBeUndefined();
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Kurznotiz für alle Wochen (Wochenboard)');
    // one undo per step, both tables at once
    await topbarUndo(page).click();
    await expect.poll(() => seriesNote(page, SID)).toBe('Matte mitnehmen');
    expect(await itemNote(page, B)).toBe('Nur B: Halle 2');
    await topbarUndo(page).click();
    await expect.poll(() => itemNote(page, B)).toBeUndefined();
    expect(await seriesNote(page, SID)).toBe('Matte mitnehmen');
    await topbarUndo(page).click();
    await expect.poll(() => seriesNote(page, SID)).toBeUndefined();
    for (const id of [A, B, C]) await expect(signIn(cardOf(page, id)), `${id}: kein Zeichen mehr`).toHaveCount(0);
    const redo = page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Wiederholen/ });
    for (let i = 0; i < 3; i++) await redo.click();
    await expect.poll(() => seriesNote(page, SID)).toBe('Matte mitnehmen und Handtuch');
    await expect.poll(() => itemNote(page, B)).toBe('Nur B: Halle 2');
    // reloading keeps it all
    d = await openDetails(page, A);
    await expect(noteText(d)).toHaveText('Matte mitnehmen und Handtuch');
    d = await openDetails(page, B);
    await expect(noteText(d)).toHaveText('Nur B: Halle 2');
    await expect(noteKind(d)).toHaveAttribute('data-notekind', 'own');
  });

  test('gewöhnliche Elemente: kein Schalter, die Notiz wie bisher', async ({ page }) => {
    await scene(page);
    const d = await openDetails(page, PLAIN);
    await write(d);
    await expect(switchIn(d)).toHaveCount(0);
    await expect(page.locator('[data-noteswitch]')).toHaveCount(0);
    await page.keyboard.type('Briefmarken');
    await page.keyboard.press('Enter');
    await expect.poll(() => itemNote(page, PLAIN)).toBe('Briefmarken');
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Notiz geändert (Wochenboard)');
  });

  test('nach „Ab hier“ in Woche C zeigen auch die Wochen des neuen Abschnitts die Notiz der Reihe – eine Quelle: der erste Abschnitt', async ({ page }) => {
    await scene(page, { recurrences: [series(SID, 'Yoga', { note: 'Gilt immer' })] });
    // C into the second column, then „Ab hier übernehmen“: a new section from C's week (the same series)
    let d = await openDetails(page, C);
    await d.getByRole('button', { name: SEED_COLUMNS[1], exact: true }).click();
    await expect(toast(page)).toContainText('Nur diese Woche geändert');
    await toast(page).getByRole('button', { name: 'Ab hier übernehmen' }).click();
    await expect.poll(async () => (await stored(page, 'recurrences')).filter((r) => r.seriesId === SID).length).toBe(2);
    const sections = (await stored(page, 'recurrences')).filter((r) => r.seriesId === SID).sort((a, b) => (a.from! < b.from! ? -1 : 1));
    expect(sections[0].id).toBe(SID);
    // the weeks of the new section show the series' note …
    for (const id of [C, `${SID}~2026-W44`]) {
      d = await openDetails(page, id);
      await expect(noteText(d)).toHaveText('Gilt immer');
      await expect(noteKind(d)).toHaveAttribute('data-notekind', 'series');
    }
    // … and follow the first section when it changes (written at A)
    d = await openDetails(page, A);
    await write(d);
    await page.keyboard.type(', auch nachher');
    await page.keyboard.press('Enter');
    await expect.poll(() => seriesNote(page, SID)).toBe('Gilt immer, auch nachher');
    d = await openDetails(page, `${SID}~2026-W44`);
    await expect(noteText(d)).toHaveText('Gilt immer, auch nachher');
    await expect(signIn(cardOf(page, C))).toHaveCount(1);
  });
});

test.describe('notiz-der-reihe Maus: Detailkarte und Routine-Tage im Kalender', { tag: ['@desktop', '@kalender'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('Detailkarte: Schalter unter der Notiz, „an“ schreibt die Notiz der Reihe (ein Rückgängig); ein Routine-Tag zeigt die Notiz seiner Woche, nur lesend', async ({ page }) => {
    await scene(page, {
      clean: true,
      recurrences: [series(SID, 'Yoga'), series(THU, 'Training', { weekdays: [4] }), series(PTS, 'Dehnen', { columnId: 'col-2', weekdays: [1, 3, 5], note: 'Mit Matte' })],
    });
    // the week item of KW 41 with points has its own note (put in, then the calendar loads)
    await expect.poll(async () => (await stored(page, 'items')).some((i) => i.id === `${PTS}~2026-W41`)).toBe(true);
    const own = (await stored(page, 'items')).find((i) => i.id === `${PTS}~2026-W41`)!;
    await writeRows(page, { items: [{ ...own, note: 'Nur diese Woche' }] });
    await gotoReady(page, '/calendar');
    const item$ = (id: string) => page.locator(`${CUR} [data-itemid="${id}"]`).filter({ visible: true }).first();
    const block = item$(`${THU}~2026-W41`);
    await expect(block).toBeVisible({ timeout: 30_000 });
    const card = page.locator(`${SCENE} [data-detailcard]`);
    // the card of Thursday's week item: Esc ends the title, the card stays; its note writes with the switch under it
    const b = await boxOf(block);
    await page.mouse.click(b.x + Math.min(24, b.width / 3), b.y + Math.min(10, b.height / 2));
    await expect(card).toHaveAttribute('data-detailcard', `${THU}~2026-W41`);
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    await card.locator('[data-cardnote]').click();
    const field = card.getByRole('textbox', { name: 'Kurznotiz' });
    await expect(field).toBeFocused();
    const toggle = card.getByRole('button', { name: SWITCH, exact: true });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.type('Ball mitbringen');
    await toggle.click();
    await expect(field).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await shot(page, card.locator('[data-shortnote]'), 'karte-schalter-an.png');
    await page.keyboard.press('Enter');
    await expect.poll(() => seriesNote(page, THU)).toBe('Ball mitbringen');
    expect(await itemNote(page, `${THU}~2026-W41`)).toBeUndefined();
    await expect(topbarUndo(page)).toHaveAccessibleName(/^Rückgängig: Kurznotiz für alle Wochen/);
    await expect(card.locator('[data-shortnote] [data-notekind]')).toHaveAttribute('data-notekind', 'series');
    await expect(block).toHaveAttribute('aria-label', /mit Kurznotiz$/);
    await shot(page, card, 'karte-ruhe-repeat.png');
    for (let i = 0; i < 2 && (await card.count()) > 0; i++) await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    // the routine days of KW 41 show the week's own note, the next week's the series'
    const day = item$(`${PTS}~2026-10-07`);
    await expect(day).toHaveAttribute('aria-label', /mit Kurznotiz$/);
    await page.waitForTimeout(450);
    // R13-G24-B1: the sign's tooltip on a routine day says the note it shows – the week's own here (no „Gilt für alle Wochen“)
    await pointAt(page, signIn(day));
    await expect(signIn(day)).toHaveAttribute('title', notePreview('Nur diese Woche'));
    const db = await boxOf(day);
    await page.mouse.click(db.x + Math.min(24, db.width / 3), db.y + Math.min(10, db.height / 2));
    const routine = page.locator(`${SCENE} [data-routinecard]`);
    await expect(routine.locator('[data-routinenote]')).toHaveText('Nur diese Woche');
    // R13-G24-B3: the picture after the card's opening transition (full opacity up the tree), not during it
    await expect.poll(() => routine.evaluate((el) => {
      let o = 1;
      for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      return o;
    })).toBe(1);
    await shot(page, routine, 'routine-karte-notiz.png');
    await expect(routine.getByRole('textbox')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator(SCENE).getByRole('toolbar', { name: 'Navigation' }).getByRole('button', { name: /vor$/ }).click();
    const next = page.locator(`${CUR} [data-itemid="${PTS}~2026-10-14"]`).filter({ visible: true }).first();
    await expect(next).toBeVisible();
    await expect(next).toHaveAttribute('aria-label', /mit Kurznotiz$/);
    await page.waitForTimeout(450);
    // the next week has no note of its own: the series' note, said first (G24-E1)
    await pointAt(page, signIn(next));
    await expect(signIn(next)).toHaveAttribute('title', `${SERIES_NOTE_HINT}: ${notePreview('Mit Matte')}`);
    const nb = await boxOf(next);
    await page.mouse.click(nb.x + Math.min(24, nb.width / 3), nb.y + Math.min(10, nb.height / 2));
    await expect(routine.locator('[data-routinenote]')).toHaveText('Mit Matte');
  });
});

test.describe('notiz-der-reihe Maus: die Notiz der Reihe rendert nur die Kasterl ihrer Reihe', { tag: ['@desktop', '@board', '@messung'] }, () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('die Notiz kommt: Card-Renders = gezeigte Kasterl der Reihe (> 0), keine anderen; ihr Text ändert sich: Card 0 (Gegenfall Inspector > 0)', async ({ page }) => {
    await scene(page, { url: '/?hud=1' });
    const d = await openDetails(page, A, '&hud=1');
    const mounted = page.locator(`${SCENE} [data-itemid^="${SID}~"][data-inline="1"]`);
    const ours = await mounted.count();
    const all = await page.locator(`${SCENE} [data-itemid][data-inline="1"]`).count();
    expect(ours, 'some week items of the series stand on the board').toBeGreaterThan(0);
    expect(all, 'and many other cards').toBeGreaterThan(ours + 10);
    await write(d);
    await page.keyboard.type('Gilt immer');
    await switchIn(d).click();
    await page.waitForTimeout(300);
    await startWindow(page, 'kommt');
    await page.keyboard.press('Enter');
    await expect.poll(() => seriesNote(page, SID)).toBe('Gilt immer');
    await expect(signIn(cardOf(page, B))).toHaveCount(1);
    await page.waitForTimeout(400);
    const comes = await stopWindow(page);
    console.log(`renders series note comes (${ours} of ${all} cards ours): ${JSON.stringify(comes)}`);
    expect(comes.Card ?? 0, 'counter case: the series’ cards render').toBeGreaterThan(0);
    expect(comes.Card ?? 0, 'only the series’ cards render, each once').toBe(ours);
    // its text changes: no card renders
    await write(d);
    await page.keyboard.type(' und Wasser');
    await page.waitForTimeout(300);
    await startWindow(page, 'text');
    await page.keyboard.press('Enter');
    await expect.poll(() => seriesNote(page, SID)).toBe('Gilt immer und Wasser');
    await page.waitForTimeout(400);
    const text = await stopWindow(page);
    console.log(`renders series note text: ${JSON.stringify(text)}`);
    expect(text.Inspector ?? 0, 'counter case in the same window: the details render').toBeGreaterThan(0);
    expect(text.Card ?? 0, 'Card while the series’ note only changes its text').toBe(0);
  });
});

test.describe('notiz-der-reihe Handy: der Schalter am Touch', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('Details-Seite: Schalter und Frage ≥ 44 × 44 px, lesbar; ein Tipp schaltet, das Schreiben geht weiter; „Ersetzen“ nimmt B seine eigene', async ({ page }) => {
    await scene(page, { recurrences: [series(SID, 'Yoga', { note: 'Gilt immer' })] });
    await expect.poll(async () => (await stored(page, 'items')).some((i) => i.id === B)).toBe(true);
    const bRow = (await stored(page, 'items')).find((i) => i.id === B)!;
    await writeRows(page, { items: [{ ...bRow, note: 'Nur B' }] });
    await gotoReady(page, `/item/${C}`);
    const d = details(page);
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's opening window (D12)
    await expect(noteText(d)).toHaveText('Gilt immer');
    const t = await boxOf(noteText(d));
    await page.touchscreen.tap(t.x + t.width - 4, t.y + 10);
    await expect(noteField(d)).toBeFocused();
    const toggle = switchIn(d);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    const ask = d.locator('[data-noteask]');
    await expect(ask).toContainText('1 Woche hat eine eigene Notiz:');
    await expectTouchZiel(toggle, 44);
    await expectTouchZiel(ask.getByRole('button', { name: 'Eigene Notizen behalten' }), 44);
    await expectTouchZiel(ask.getByRole('button', { name: 'Eigene Notizen ersetzen' }), 44);
    await expectLesbar(ask.getByText('1 Woche hat eine eigene Notiz:'));
    await expectLesbar(noteField(d));
    await shot(page, d.locator('[data-shortnote]'), 'handy-schalter-frage.png');
    await ask.getByRole('button', { name: 'Eigene Notizen ersetzen' }).tap();
    await expect(noteField(d)).toBeFocused();
    await expect(ask.getByRole('button', { name: 'Eigene Notizen ersetzen' })).toHaveAttribute('aria-pressed', 'true');
    // a tap on the switch: off and on again, the writing goes on
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(noteField(d)).toBeFocused();
    await expect(ask).toHaveCount(0);
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' (neu)');
    await page.keyboard.press('Enter');
    await expect.poll(() => seriesNote(page, SID)).toBe('Gilt immer (neu)');
    await expect.poll(() => itemNote(page, B)).toBeUndefined();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test.describe('notiz-der-reihe iPad: der Schalter am Touch (Overlay)', { tag: ['@ipad', '@details'] }, () => {
  test('Schalter ≥ 44 × 44 px und lesbar bei 820 px; ein Tipp schaltet, das Schreiben geht weiter', async ({ page }) => {
    await scene(page);
    const d = await openDetails(page, A);
    const t = await boxOf(noteText(d));
    await page.touchscreen.tap(t.x + t.width - 4, t.y + 10);
    await expect(noteField(d)).toBeFocused();
    const toggle = switchIn(d);
    await expectTouchZiel(toggle, 44);
    await page.keyboard.type('Für alle');
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(noteField(d)).toBeFocused();
    await expectLesbar(noteField(d));
    await shot(page, d.locator('[data-shortnote]'), 'ipad-schalter.png');
    await d.getByRole('button', { name: 'Schließen', exact: true }).tap();
    await expect.poll(() => seriesNote(page, SID)).toBe('Für alle');
  });
});
