// r13-g9 (Robin N084 V392: „aja kurznotiz muss weiter rauf in wochenboard seitenansicht aufnehmen“; N098 V433 „kurznotiz zu
// unauffällig … oder zumindest weiter oben.“, V434 „… und nicht permantentne schreibfeld.“; Auftrag runde13-gestaltung, Paket G9,
// G9-E1 to E5): the short note stands right under the title row, without a heading, as text at rest (a quiet note sign before it,
// „Kurznotiz hinzufügen“ when empty, at most four lines with „…“). A click or tap without movement writes at the place it hit (the
// same text at the same place, an accent line below), a drag marks text; Enter takes it over with one undo entry, Esc discards,
// a click beside, „Schließen“ and a switch take it over; 1.000 characters and the hint as r13-u1; the text at rest is a tab stop
// (Titel → Kurznotiz → Spalte), Enter or Space writes at the end. The note stands in the panel's first frame (G9-E5).
// Checked: desktop 1440 × 900 (mouse; the panel in-flow on the right), iPad portrait 820 × 1180 (touch; the overlay), the phone
// 390 × 844 (touch; the route item/[id]). The calendar's detail card with the same building block: r13-u2 (unchanged).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, mouseDrag, onScreen, type Point, SEED_COLUMNS, test } from './fixtures';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const noteRow = (d: Locator): Locator => d.locator('[data-shortnote]');
const noteText = (d: Locator): Locator => d.locator('[data-notetext]');
const noteField = (d: Locator): Locator => d.getByRole('textbox', { name: 'Kurznotiz' });
const noteButton = (d: Locator): Locator => d.getByRole('button', { name: 'Kurznotiz bearbeiten', exact: true });
const eyebrow = (d: Locator, name: string): Locator => d.getByText(name, { exact: true });
const toast = (page: Page): Locator => page.getByRole('alert');
const topbarUndo = (page: Page): Locator => page.locator(SCENE).getByRole('toolbar', { name: 'Kopfzeile' }).getByRole('button', { name: /^Rückgängig/ });

const NOTED = 'g9-noted';
const EMPTY = 'g9-empty';
const LONG = 'g9-long';
const NOTE = 'Mit Anna ins Kino gehen und danach essen';
/** Words with spaces (they wrap), cut to exactly `n` characters. */
const words = (n: number): string => 'Mit Anna ins Kino gehen und danach noch kurz essen. '.repeat(Math.ceil(n / 52) + 1).slice(0, n);
const LONG_NOTE = words(420);
/** LINE.body of the tokens (15/23): the note's line at rest and while writing. */
const LINE_BODY = 23;

interface StoredItem {
  id: string;
  note?: string;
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
const storedNote = async (page: Page, id: string) => (await readStore<StoredItem>(page, 'items')).find((i) => i.id === id)?.note;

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

/** Three items of their own in KW 41, first column, without a day: a short note, none, a long one. */
async function seed(page: Page): Promise<void> {
  await gotoReady(page, '/');
  const columns = (await readStore<{ id: string; order: number }>(page, 'columns')).sort((a, b) => a.order - b.order);
  const at = Date.now();
  const base = { columnId: columns[0].id, week: '2026-W41', createdAt: at, updatedAt: at };
  await putRecords(page, 'items', [
    { ...base, id: NOTED, title: 'Zahnarzt anrufen', sortKey: 'a0', note: NOTE },
    { ...base, id: EMPTY, title: 'Rechnung zahlen', sortKey: 'a1' },
    { ...base, id: LONG, title: 'Lange Notiz', sortKey: 'a2', note: LONG_NOTE },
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

/** A point just inside the character `offset` of `word` in the rendered text of `root`: a click there puts the caret before it. */
async function pointInText(root: Locator, word: string, offset: number): Promise<Point> {
  const p = await root.evaluate(
    (el, { w, o }) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = (n as Text).data.indexOf(w);
        if (i < 0) continue;
        const range = document.createRange();
        range.setStart(n, i + o);
        range.setEnd(n, i + o + 1);
        const r = range.getBoundingClientRect();
        return { x: r.left + 1, y: r.top + r.height / 2 };
      }
      return null;
    },
    { w: word, o: offset },
  );
  expect(p, `„${word}“ in the note`).not.toBeNull();
  return p!;
}

const caretOf = (field: Locator): Promise<number> => field.evaluate((el) => (el as HTMLTextAreaElement).selectionStart);

/** The top of the column chips (the first chip row under the note). */
async function chipsTop(d: Locator): Promise<number> {
  let top = Infinity;
  for (const name of SEED_COLUMNS) top = Math.min(top, (await boxOf(d.getByRole('button', { name, exact: true }))).y);
  return top;
}

/** G9-E1: the note right under the title row (≤ 8 px), above the column chips; at rest text, no field. */
async function expectPlace(d: Locator): Promise<void> {
  const row = await boxOf(d.locator('[data-titlerow]'));
  const n = await boxOf(noteRow(d));
  expect(n.y - (row.y + row.height), 'note right under the title row').toBeGreaterThanOrEqual(-0.5);
  expect(n.y - (row.y + row.height), 'note right under the title row (≤ 8 px)').toBeLessThanOrEqual(8);
  expect(n.y, 'the note’s top above the column chips’ top').toBeLessThan(await chipsTop(d));
  expect(n.y + n.height, 'the note above the column chips').toBeLessThanOrEqual((await chipsTop(d)) + 0.5);
  await expect(noteRow(d)).toHaveAttribute('data-shortnote', 'rest');
  await expect(noteField(d), 'at rest no field').toHaveCount(0);
  await expect(noteRow(d).locator('textarea, input')).toHaveCount(0);
  await expect(eyebrow(d, 'KURZNOTIZ'), 'no heading „Kurznotiz“ any more').toHaveCount(0);
}

/** A picture of the title row, the note and the column chips (the changed place). */
async function shotPlace(page: Page, d: Locator, name: string): Promise<void> {
  const p = await boxOf(d);
  const row = await boxOf(d.locator('[data-titlerow]'));
  const vw = page.viewportSize()!.width;
  const x = Math.max(0, p.x - 4);
  await page.screenshot({ path: test.info().outputPath(name), clip: { x, y: Math.max(0, row.y - 8), width: Math.min(p.width + 4, vw - x), height: (await chipsTop(d)) + 48 - Math.max(0, row.y - 8) } });
}

test.describe('r13-g9: Kurznotiz unter dem Titel, Maus 1440', { tag: ['@desktop', '@details'] }, () => {
  test('the note stands right under the title, text at rest with its sign, from the panel’s first frame; empty it says „Kurznotiz hinzufügen“', async ({ page }) => {
    await seed(page);
    // the opening's frames: wherever the title stands in the details, the note's text stands with it (G9-E5)
    await page.evaluate(() => {
      const w = window as unknown as { __g9: { title: boolean; note: string | null }[]; __g9on: boolean };
      w.__g9 = [];
      w.__g9on = true;
      const tick = () => {
        if (!w.__g9on) return;
        const d = document.querySelector('[data-tabscene="active"] [data-panel="details"]');
        if (d) w.__g9.push({ title: !!d.querySelector('[data-titlerow]'), note: d.querySelector('[data-notetext]')?.textContent ?? null });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // r13-ab (L-78): since r13-gk3 the bar is 57 px and the column heads end at 101 px – the week's first card starts at 110 px, so
    // the inset below the heads is 100 (before 120: off screen)
    const card = await onScreen(page.locator(`${SCENE} [data-itemid="${NOTED}"][data-inline="1"]`), { inset: { top: 100, bottom: 120, right: 420 } });
    await card.locator('[data-cardtitle]').click();
    const d = details(page);
    await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
    const frames = await page.evaluate(() => {
      const w = window as unknown as { __g9: { title: boolean; note: string | null }[]; __g9on: boolean };
      w.__g9on = false;
      return w.__g9;
    });
    const withTitle = frames.filter((f) => f.title);
    expect(withTitle.length, 'frames with the details').toBeGreaterThan(0);
    expect(withTitle.every((f) => f.note === NOTE), 'the note in every frame with the title').toBe(true);
    await page.keyboard.press('Escape'); // the click's title edit in the card
    await expectPlace(d);
    await expect(noteText(d)).toHaveText(NOTE);
    await expect(noteButton(d)).toHaveCount(1);
    await expect(noteRow(d).locator('svg'), 'the quiet note sign').toHaveCount(1);
    const sign = await boxOf(noteRow(d).locator('svg'));
    const text = await boxOf(noteText(d));
    expect(sign.x + sign.width, 'the sign before the text').toBeLessThanOrEqual(text.x);
    expect(Math.abs(sign.y + sign.height / 2 - (text.y + LINE_BODY / 2)), 'the sign in the middle of the first line').toBeLessThanOrEqual(1);
    await shotPlace(page, d, 'notiz-1440.png');
    const ink = await noteText(d).evaluate((el) => getComputedStyle(el).color);

    // empty: „Kurznotiz hinzufügen“ in the quieter colour, in the same place
    const e = await openDetails(page, EMPTY);
    await expectPlace(e);
    await expect(noteText(e)).toHaveText('Kurznotiz hinzufügen');
    expect(await noteText(e).evaluate((el) => getComputedStyle(el).color), 'the empty note is muted, not ink').not.toBe(ink);
    await shotPlace(page, e, 'notiz-1440-leer.png');
  });

  test('a click into a word writes there (± 1 character), the first line stays in its place; Enter takes it over with one undo entry; a drag marks and stays reading', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, NOTED);
    // a drag over the text marks it and writes nothing
    const t = await boxOf(noteText(d));
    await mouseDrag(page, { x: t.x + 2, y: t.y + LINE_BODY / 2 }, { x: t.x + 90, y: t.y + LINE_BODY / 2 }, { steps: 8 });
    await expect(noteField(d)).toHaveCount(0);
    expect(await page.evaluate(() => window.getSelection()?.toString().length ?? 0), 'the drag marked text').toBeGreaterThan(0);
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    const rest = await boxOf(noteText(d));
    const signRest = await boxOf(noteRow(d).locator('svg'));
    const at = await pointInText(noteText(d), 'Kino', 2);
    await page.mouse.click(at.x, at.y);
    const field = noteField(d);
    await expect(field).toBeFocused();
    await expect(noteRow(d)).toHaveAttribute('data-shortnote', 'write');
    const caret = await caretOf(field);
    expect(Math.abs(caret - (NOTE.indexOf('Kino') + 2)), `caret at the clicked character (${caret})`).toBeLessThanOrEqual(1);
    const writing = await boxOf(field);
    expect(Math.abs(writing.x - rest.x), 'the first line keeps its x').toBeLessThanOrEqual(1);
    expect(Math.abs(writing.y - rest.y), 'the first line keeps its y').toBeLessThanOrEqual(1);
    const signWrite = await boxOf(noteRow(d).locator('svg'));
    expect(Math.abs(signWrite.y - signRest.y) + Math.abs(signWrite.x - signRest.x), 'the sign stays').toBeLessThanOrEqual(1);
    await shotPlace(page, d, 'notiz-1440-schreiben.png');
    await page.keyboard.type(' heute');
    await page.keyboard.press('Enter');
    await expect(field).toHaveCount(0);
    const changed = NOTE.slice(0, caret) + ' heute' + NOTE.slice(caret);
    await expect.poll(() => storedNote(page, NOTED)).toBe(changed);
    await expect(noteText(d)).toHaveText(changed);
    // the key ended the writing: the note at rest has the focus (Tab goes on from there)
    await expect(noteButton(d)).toBeFocused();
    await expect(topbarUndo(page)).toHaveAccessibleName('Rückgängig: Notiz geändert (Wochenboard)');
    await topbarUndo(page).click();
    await expect.poll(() => storedNote(page, NOTED)).toBe(NOTE);
    await expect(noteText(d)).toHaveText(NOTE);
  });

  test('Esc discards (the details stay, the next Esc closes them); a click beside, „Schließen“ and a switch to another card take it over', async ({ page }) => {
    await seed(page);
    let d = await openDetails(page, NOTED);
    // Esc: the draft goes, the details stay; the next Esc closes them (BM-02)
    await noteText(d).click();
    await expect(noteField(d)).toBeFocused();
    await page.keyboard.type('XYZ');
    await page.keyboard.press('Escape');
    await expect(noteField(d)).toHaveCount(0);
    await expect(noteText(d)).toHaveText(NOTE);
    expect(await storedNote(page, NOTED)).toBe(NOTE);
    await expect(noteButton(d)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-panel="details"]').filter({ visible: true })).toHaveCount(0);

    // a click beside: taken over, reading again
    d = await openDetails(page, NOTED);
    await noteText(d).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' A');
    await eyebrow(d, 'WOCHE').click();
    await expect(noteField(d)).toHaveCount(0);
    await expect.poll(() => storedNote(page, NOTED)).toBe(`${NOTE} A`);
    await expect(noteText(d)).toHaveText(`${NOTE} A`);

    // „Schließen“: taken over, the details close
    await noteText(d).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' B');
    await d.getByRole('button', { name: 'Schließen', exact: true }).click();
    await expect.poll(() => storedNote(page, NOTED)).toBe(`${NOTE} A B`);
    await expect(page.locator('[data-panel="details"]').filter({ visible: true })).toHaveCount(0);

    // a switch to another card: taken over, the details show the other item with its own (empty) note
    d = await openDetails(page, NOTED);
    await noteText(d).click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' C');
    const other = await onScreen(page.locator(`${SCENE} [data-itemid="${EMPTY}"][data-inline="1"]`), { inset: { top: 100, bottom: 120, right: 420 } });
    await other.locator('[data-cardtitle]').click();
    await expect(details(page)).toHaveAttribute('data-detailsitem', EMPTY);
    await expect.poll(() => storedNote(page, NOTED)).toBe(`${NOTE} A B C`);
    await expect(noteText(details(page))).toHaveText('Kurznotiz hinzufügen');
    await expect(noteField(details(page))).toHaveCount(0);
  });

  test('1.000 characters and the hint as r13-u1; a long note at rest shows four lines with „…“, while writing all of it up to six lines', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, EMPTY);
    await noteText(d).click();
    const field = noteField(d);
    await expect(field).toBeFocused();
    const hint = d.locator('[data-notehint]');
    await page.keyboard.insertText(words(279));
    await expect(hint).toHaveCount(0);
    await page.keyboard.type('y');
    await expect(hint).toContainText('Länger?');
    await expect(hint.getByRole('button', { name: 'Als Dokument anlegen' })).toBeVisible();
    await page.keyboard.insertText(words(900));
    await expect(toast(page)).toContainText('Kurznotiz gekürzt – höchstens 1.000 Zeichen');
    expect((await field.inputValue()).length).toBe(1000);
    await expect(hint).toContainText('Höchstens 1.000 Zeichen. Länger?');
    await page.keyboard.type('q');
    expect((await field.inputValue()).length, 'typing at the limit is not taken').toBe(1000);
    // the field grew with its text up to six lines and scrolls inside
    const f = await boxOf(field);
    expect(f.height, 'grew').toBeGreaterThan(4 * LINE_BODY);
    expect(f.height, 'at most six lines').toBeLessThanOrEqual(6 * LINE_BODY + 4 + 1);
    expect(await field.evaluate((el) => el.scrollHeight > el.clientHeight + 4), 'scrolls inside').toBe(true);
    const typed = await field.inputValue();
    // „Als Dokument anlegen“ under the six-line field: the press takes the note over, the field stays until the click arrived (it
    // is taller than the text at rest), so the click reaches the button – a new document of the item, in writing
    await hint.getByRole('button', { name: 'Als Dokument anlegen' }).click();
    await expect(d.getByRole('textbox', { name: 'Dokument' })).toBeFocused();
    await expect.poll(() => storedNote(page, EMPTY)).toBe(typed.trim());
    await expect(noteField(d)).toHaveCount(0);

    // a long note at rest: four lines with „…“ (the line clamp), the hint stays
    const l = await openDetails(page, LONG);
    const text = noteText(l);
    expect(Math.abs((await boxOf(text)).height - 4 * LINE_BODY), 'four lines at rest').toBeLessThanOrEqual(1);
    expect(await text.evaluate((el) => getComputedStyle(el).webkitLineClamp), 'clamped with „…“').toBe('4');
    expect(await text.evaluate((el, line) => el.scrollHeight > el.clientHeight + line, LINE_BODY), 'the rest is hidden at rest').toBe(true);
    await expect(l.locator('[data-notehint]')).toContainText('Länger?');
    await shotPlace(page, l, 'notiz-1440-lang.png');
    // writing shows all of it (six lines, scrolling inside), the caret where the click hit
    const at = await pointInText(text, 'Kino', 1);
    await page.mouse.click(at.x, at.y);
    const lf = noteField(l);
    await expect(lf).toBeFocused();
    expect(await lf.inputValue()).toBe(LONG_NOTE);
    expect(Math.abs((await caretOf(lf)) - (LONG_NOTE.indexOf('Kino') + 1)), 'caret at the clicked character').toBeLessThanOrEqual(1);
    expect((await boxOf(lf)).height).toBeLessThanOrEqual(6 * LINE_BODY + 4 + 1);
    await page.keyboard.press('Escape');
    expect(await storedNote(page, LONG)).toBe(LONG_NOTE);
  });

  test('the keyboard: Titel → Kurznotiz → Spalte; Enter or Space writes at the end, Enter takes it over and hands the focus back', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, NOTED);
    await d.getByRole('button', { name: /^Titel ändern: / }).focus();
    // Tab from the title: only the title row's own controls (Erledigt) lie before the note
    let steps = 0;
    while (steps < 4) {
      await page.keyboard.press('Tab');
      steps++;
      if (await noteButton(d).evaluate((el) => el === document.activeElement)) break;
      expect(await page.evaluate(() => !!document.activeElement?.closest('[data-titlerow]')), 'between the title and the note only the title row').toBe(true);
    }
    await expect(noteButton(d)).toBeFocused();
    await page.keyboard.press('Enter');
    const field = noteField(d);
    await expect(field).toBeFocused();
    expect(await caretOf(field), 'Enter writes at the end').toBe(NOTE.length);
    await page.keyboard.type('!');
    await page.keyboard.press('Enter');
    await expect.poll(() => storedNote(page, NOTED)).toBe(`${NOTE}!`);
    await expect(noteButton(d)).toBeFocused();
    // Tab goes on to the column chips
    await page.keyboard.press('Tab');
    await expect(d.getByRole('button', { name: SEED_COLUMNS[0], exact: true })).toBeFocused();
    // Space writes as well; Esc discards and hands the focus back
    await page.keyboard.press('Shift+Tab');
    await expect(noteButton(d)).toBeFocused();
    await page.keyboard.press(' ');
    await expect(field).toBeFocused();
    expect(await caretOf(field)).toBe(NOTE.length + 1);
    await page.keyboard.type('weg');
    await page.keyboard.press('Escape');
    await expect(field).toHaveCount(0);
    await expect(noteButton(d)).toBeFocused();
    expect(await storedNote(page, NOTED)).toBe(`${NOTE}!`);
  });
});

test.describe('r13-g9: Kurznotiz unter dem Titel, Maus 1440, dunkel', { tag: ['@desktop', '@details'] }, () => {
  test.use({ colorScheme: 'dark' });
  test('the note’s place in the dark theme (picture)', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, NOTED);
    await expectPlace(d);
    await shotPlace(page, d, 'notiz-1440-dunkel.png');
  });
});

test.describe('r13-g9: Kurznotiz unter dem Titel, iPad hoch 820 (Touch, Overlay)', { tag: ['@ipad', '@details'] }, () => {
  test('under the title, a 44-px row; a tap into a word writes there, the first line stays; a tap beside and „Schließen“ take it over', async ({ page }) => {
    await seed(page);
    const d = await openDetails(page, NOTED);
    await expectPlace(d);
    expect((await boxOf(noteButton(d))).height, 'a tap target of 44 px').toBeGreaterThanOrEqual(43.5);
    await shotPlace(page, d, 'notiz-820.png');
    const rest = await boxOf(noteText(d));
    const at = await pointInText(noteText(d), 'Kino', 2);
    await page.touchscreen.tap(at.x, at.y);
    const field = noteField(d);
    await expect(field).toBeFocused();
    const caret = await caretOf(field);
    expect(Math.abs(caret - (NOTE.indexOf('Kino') + 2)), `caret at the tapped character (${caret})`).toBeLessThanOrEqual(1);
    const writing = await boxOf(field);
    expect(Math.abs(writing.x - rest.x) + Math.abs(writing.y - rest.y), 'the first line stays').toBeLessThanOrEqual(1);
    await page.keyboard.type(' heute');
    const w = await boxOf(eyebrow(d, 'WOCHE'));
    await page.touchscreen.tap(w.x + 4, w.y + w.height / 2);
    await expect(noteField(d)).toHaveCount(0);
    const changed = NOTE.slice(0, caret) + ' heute' + NOTE.slice(caret);
    await expect.poll(() => storedNote(page, NOTED)).toBe(changed);
    // „Schließen“ while writing
    const t = await boxOf(noteText(d));
    await page.touchscreen.tap(t.x + t.width - 4, t.y + LINE_BODY / 2);
    await expect(noteField(d)).toBeFocused();
    await page.keyboard.type('X');
    await d.getByRole('button', { name: 'Schließen', exact: true }).tap();
    await expect.poll(() => storedNote(page, NOTED)).toContain('X');
  });
});

test.describe('r13-g9: Kurznotiz auf der Details-Seite am Handy 390 (Touch)', { tag: ['@mobile', '@details', '@handy'] }, () => {
  test('under the title, a 44-px row; a tap writes at the place, Enter takes it over; „Schließen“ while writing takes it over', async ({ page }) => {
    await seed(page);
    await gotoReady(page, `/item/${NOTED}`);
    const d = details(page);
    await expect(d).toBeVisible();
    await page.waitForTimeout(400); // the route's opening window (D12)
    await expectPlace(d);
    expect((await boxOf(noteButton(d))).height, 'a tap target of 44 px').toBeGreaterThanOrEqual(43.5);
    await shotPlace(page, d, 'notiz-390.png');
    const rest = await boxOf(noteText(d));
    const at = await pointInText(noteText(d), 'Kino', 2);
    await page.touchscreen.tap(at.x, at.y);
    const field = noteField(d);
    await expect(field).toBeFocused();
    const caret = await caretOf(field);
    expect(Math.abs(caret - (NOTE.indexOf('Kino') + 2)), `caret at the tapped character (${caret})`).toBeLessThanOrEqual(1);
    const writing = await boxOf(field);
    expect(Math.abs(writing.x - rest.x) + Math.abs(writing.y - rest.y), 'the first line stays').toBeLessThanOrEqual(1);
    await page.keyboard.type(' heute');
    await page.keyboard.press('Enter');
    await expect(noteField(d)).toHaveCount(0);
    const changed = NOTE.slice(0, caret) + ' heute' + NOTE.slice(caret);
    await expect.poll(() => storedNote(page, NOTED)).toBe(changed);
    const t = await boxOf(noteText(d));
    await page.touchscreen.tap(t.x + 8, t.y + LINE_BODY / 2);
    await expect(noteField(d)).toBeFocused();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' Y');
    await d.getByRole('button', { name: 'Schließen', exact: true }).tap();
    await expect(page).not.toHaveURL(/\/item\//);
    await expect.poll(() => storedNote(page, NOTED)).toBe(`${changed} Y`);
  });
});
