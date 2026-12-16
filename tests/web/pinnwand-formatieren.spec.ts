// Pinboard: formatting and the caret at the start of writing (Paket r14-gl6, Auftrag runde14-1.1-grundlagen Fassung 3; N378
// G-E14, G-E15). The scenarios S1 to S9 of SYNTHESE §5 block A
// (.werkstatt/n378-pinnwand/), every expectation derived from the input (never only that a placeholder is there):
// S1 a marked word bold (the first and the last), S2 everything marked bold (Robin's picture), S3 list, checkbox and code with a
// selection, S4 Ctrl+B (the counter-check, green before and after), S5 bold in the details field and in the Markdown editor, S6
// without a selection (bold, code, list, table), S7 a double press into the empty space of a high note marks nothing, S8 a press
// there writes at the end, S9 the toolbar of a note at the area's top edge stays in the picture, S17 (Nachbesserung, R14-GL6-G1,
// G2) a high note at the area's top: its toolbar above it, docked above its ring once its top is scrolled out.
// Mouse 1440 (desktop), touch 820 × 1180 (ipad) and 1180 × 820 (a block in the project ipad), the touch over CDP.
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, openCanvasAt, type Point, test, timedMouse } from './fixtures';
import { expectTouchZiel } from './lesbarkeit';
import { fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const NOTE_2 = 'canvas-allgemein~doc~note-02';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const writer = (page: Page): Locator => page.locator(`${SCENE} [data-cardediting]`);
const field = (page: Page): Locator => writer(page).getByRole('textbox', { name: 'Dokument' });
const toolButton = (scope: Locator, name: string): Locator => scope.getByRole('button', { name, exact: true });
/** The floating toolbar of the card written in: with the card's controls, above its ring (r14-gl6 Nachbesserung, R14-GL6-G2). */
const toolbar = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-cardtoolbar="${id}"]`);
const cardTool = (page: Page, id: string, name: string): Locator => toolButton(toolbar(page, id), name);

type Hook = { ui(): { editing?: { id: string; kind: string } } | null };
const editing = (page: Page) => page.evaluate(() => (window as unknown as { __appCanvas: Hook }).__appCanvas.ui()?.editing);

/** The stored Markdown of a document (IndexedDB, what a reload shows). */
function storedText(page: Page, docId: string): Promise<string> {
  return page.evaluate(
    (id) =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const get = db.transaction('documents', 'readonly').objectStore('documents').get(id);
          get.onsuccess = () => {
            resolve((get.result as { markdown?: string } | undefined)?.markdown ?? '');
            db.close();
          };
          get.onerror = () => reject(get.error);
        };
      }),
    docId,
  );
}

/** The focused field's selection: its text and its start. */
const selection = (page: Page) =>
  page.evaluate(() => {
    const t = document.activeElement as HTMLTextAreaElement | null;
    return t && typeof t.selectionStart === 'number' ? { marked: t.value.slice(t.selectionStart, t.selectionEnd), start: t.selectionStart, end: t.selectionEnd } : null;
  });
const marked = async (page: Page) => (await selection(page))?.marked ?? '(kein Feld)';

/** One finger's tap over CDP (Playwright's own tap did not choose a card on the pinboard). */
async function fingerTap(page: Page, p: Point): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await cdp.detach();
  }
}

/** A press: a click with the mouse, a tap with the finger. */
async function pressAt(page: Page, p: Point, touch: boolean): Promise<void> {
  if (touch) await fingerTap(page, p);
  else await page.mouse.click(p.x, p.y);
}

/** Two presses 120 ms (finger: 100 ms) apart at `p`: a double click or a double tap. */
async function doublePress(page: Page, p: Point, touch: boolean): Promise<void> {
  if (!touch) {
    const mouse = await timedMouse(page);
    await mouse.click(p.x, p.y, 0);
    await mouse.click(p.x, p.y, 120, 2);
    await mouse.detach();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  try {
    for (const pause of [100, 0]) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y, id: 1 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      if (pause) await page.waitForTimeout(pause);
    }
  } finally {
    await cdp.detach();
  }
}

/** A toolbar button pressed: clicked with the mouse, tapped with the finger. */
async function pressTool(button: Locator, touch: boolean): Promise<void> {
  if (touch) await button.tap();
  else await button.click();
}

/** A point just inside letter `offset` of `word` in the card's read text. */
async function wordAt(page: Page, id: string, word: string, offset = 1): Promise<Point> {
  const reader = card(page, id).locator('[data-reader]');
  await expect(reader).toBeVisible({ timeout: 30_000 });
  const at = await reader.evaluate(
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
  expect(at, `„${word}“ in the read text`).not.toBeNull();
  return at!;
}

/** The pinboard at 100 % at the world's origin (notes in a row at y 48, documents at y 192). */
const openAt100 = (page: Page) => openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);

/** Chooses the card with a press at `at`, then a second press there after the double-tap window writes in it. */
async function writeAt(page: Page, id: string, at: Point, touch: boolean): Promise<void> {
  await pressAt(page, at, touch);
  await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
  await page.waitForTimeout(600);
  await pressAt(page, at, touch);
  await expect(field(page)).toBeFocused();
  await expect.poll(async () => (await editing(page))?.id).toBe(id);
}

/** Chooses the card at `at`, then a double press there marks the word it hits and writes. */
async function markWordAt(page: Page, id: string, at: Point, touch: boolean): Promise<void> {
  await pressAt(page, at, touch);
  await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
  await page.waitForTimeout(600);
  await doublePress(page, at, touch);
  await expect(field(page)).toBeFocused();
}

/** Esc saves; the saved text once the save has landed. */
async function saveAndExpect(page: Page, docId: string, expected: string): Promise<void> {
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await editing(page))?.id).toBeUndefined();
  await expect.poll(() => storedText(page, docId)).toBe(expected);
}

/**
 * A note moved behind the store's back to a free spot above the row of notes (world 48 / −400) with a fixed height of 320, and the
 * pinboard opened there at 100 %: its text one line at the top, empty space below (no card below it).
 */
async function highNote(page: Page): Promise<void> {
  await page.goto('/pinnwand');
  await expect.poll(() => page.locator(`${SCENE} [data-canvascard]`).count(), { timeout: 60_000 }).toBeGreaterThan(0);
  await page.evaluate(
    (cid) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('canvas_cards', 'readwrite');
          const cards = tx.objectStore('canvas_cards');
          const get = cards.get(cid);
          get.onsuccess = () => cards.put({ ...(get.result as object), x: 48, y: -400, height: 320 });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    NOTE,
  );
  await openCanvasAt(page, { x: 0, y: -440, zoom: 1 }, 1);
  await expect(card(page, NOTE)).toBeVisible();
}

/** A point in the empty space of the high note: its middle across, 80 px above its bottom – not on its read text. */
async function emptySpot(page: Page): Promise<Point> {
  const c = await boxOf(card(page, NOTE));
  const p = { x: c.x + c.width / 2, y: c.y + c.height - 80 };
  const onText = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-reader]'), p);
  expect(onText, 'the spot lies beside the read text').toBe(false);
  return p;
}

// ---------------------------------------------------------------------------------------------------------------- the cases

async function s1BoldWord(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  for (const word of ['Milch', 'Kaffee']) {
    const before = await storedText(page, 'note-01');
    const at = await wordAt(page, NOTE, word, 2);
    await markWordAt(page, NOTE, at, touch);
    await expect.poll(() => marked(page), { message: `the double press marks „${word}“` }).toBe(word);
    await pressTool(cardTool(page, NOTE, 'Fett einfügen'), touch);
    await expect(field(page)).toBeFocused();
    await saveAndExpect(page, 'note-01', before.replace(word, `**${word}**`));
    // the next word starts from the card at rest (not chosen)
    await page.keyboard.press('Escape');
  }
}

async function s2BoldAll(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  const before = await storedText(page, 'note-01');
  await writeAt(page, NOTE, await wordAt(page, NOTE, 'Brot'), touch);
  await page.keyboard.press('Control+a');
  await expect.poll(() => marked(page)).toBe(before);
  await pressTool(cardTool(page, NOTE, 'Fett einfügen'), touch);
  await expect(field(page)).toBeFocused();
  await saveAndExpect(page, 'note-01', `**${before}**`);
}

async function s3LinePrefixAndCode(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  const cases: [string, (t: string) => string][] = [
    ['Liste einfügen', (t) => t.split('\n').map((l) => `- ${l}`).join('\n')],
    ['Checkbox einfügen', (t) => t.split('\n').map((l) => `- [ ] ${l}`).join('\n')],
    ['Code einfügen', (t) => `\`${t}\``],
  ];
  for (const [name, expected] of cases) {
    const before = await storedText(page, 'note-01');
    await writeAt(page, NOTE, await wordAt(page, NOTE, 'Brot'), touch);
    await page.keyboard.press('Control+a');
    await pressTool(cardTool(page, NOTE, name), touch);
    await expect(field(page)).toBeFocused();
    await saveAndExpect(page, 'note-01', expected(before));
    await restoreText(page, before, touch);
  }
}

/** Writes the note's text back to `text` (for the next button of a case). */
async function restoreText(page: Page, text: string, touch: boolean): Promise<void> {
  await page.keyboard.press('Escape');
  await writeAt(page, NOTE, await wordAt(page, NOTE, 'Brot'), touch);
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(text);
  await saveAndExpect(page, 'note-01', text);
  await page.keyboard.press('Escape');
}

async function s4CtrlB(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  const before = await storedText(page, 'note-01');
  await writeAt(page, NOTE, await wordAt(page, NOTE, 'Brot'), touch);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+b');
  await saveAndExpect(page, 'note-01', `**${before}**`);
}

async function s6WithoutSelection(page: Page, touch: boolean): Promise<void> {
  await openAt100(page);
  const before = await storedText(page, 'note-01');
  // bold: at the end after a space, „****“ with the caret between – the letter typed goes in
  await writeAt(page, NOTE, await wordAt(page, NOTE, 'Brot'), touch);
  await page.keyboard.press('Control+End');
  await page.keyboard.insertText(' ');
  await pressTool(cardTool(page, NOTE, 'Fett einfügen'), touch);
  await page.keyboard.insertText('X');
  await saveAndExpect(page, 'note-01', `${before} **X**`);
  await restoreText(page, before, touch);
  // the caret before „Kaffee“: the list switches the whole line, the table comes after the line's end with its first cell marked
  for (const [name, expected, mark] of [
    ['Liste einfügen', `- ${before}`, ''],
    ['Tabelle einfügen', `${before}\n\n| A | B |\n| --- | --- |\n| 1 | 2 |`, 'A'],
  ] as const) {
    await writeAt(page, NOTE, await wordAt(page, NOTE, 'Brot'), touch);
    const at = before.indexOf('Kaffee');
    await field(page).evaluate((el, i) => (el as HTMLTextAreaElement).setSelectionRange(i, i), at);
    await pressTool(cardTool(page, NOTE, name), touch);
    await expect(field(page)).toBeFocused();
    await expect.poll(() => marked(page), { message: `${name}: what is marked after it` }).toBe(mark);
    await saveAndExpect(page, 'note-01', expected);
    await restoreText(page, before, touch);
  }
  // code in an empty note: a fence with „code“ marked inside, typing replaces it
  await writeAt(page, NOTE, await wordAt(page, NOTE, 'Brot'), touch);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect.poll(() => fieldValue(field(page))).toBe('');
  await pressTool(cardTool(page, NOTE, 'Code einfügen'), touch);
  await expect.poll(() => marked(page)).toBe('code');
  await page.keyboard.insertText('let a');
  await saveAndExpect(page, 'note-01', '```\nlet a\n```');
}

async function s7DoublePressEmpty(page: Page, touch: boolean): Promise<void> {
  await highNote(page);
  const before = await storedText(page, 'note-01');
  const p = await emptySpot(page);
  await pressAt(page, p, touch);
  await expect(card(page, NOTE)).toHaveAttribute('data-chosen', '1');
  await page.waitForTimeout(600);
  await doublePress(page, p, touch);
  await expect(field(page)).toBeFocused();
  await page.waitForTimeout(400);
  expect(await selection(page), 'nothing marked, the caret at the end').toEqual({ marked: '', start: before.length, end: before.length });
  await page.keyboard.insertText('ZZ');
  await saveAndExpect(page, 'note-01', `${before}ZZ`);
}

async function s8PressEmpty(page: Page, touch: boolean): Promise<void> {
  await highNote(page);
  const before = await storedText(page, 'note-01');
  await writeAt(page, NOTE, await emptySpot(page), touch);
  await page.waitForTimeout(400);
  expect(await selection(page), 'the caret at the end').toEqual({ marked: '', start: before.length, end: before.length });
  await page.keyboard.insertText('ZZ');
  await saveAndExpect(page, 'note-01', `${before}ZZ`);
}

type Box = Awaited<ReturnType<typeof boxOf>>;

/**
 * The toolbar of the card written in, the card and the area once the camera came to rest (it gives the toolbar its room after the
 * double-tap window, r14-gl6 Nachbesserung): two looks 150 ms apart with the same boxes.
 */
async function restingToolbar(page: Page, id: string): Promise<{ bar: Box; c: Box; area: Box }> {
  await page.waitForTimeout(500);
  let last = '';
  await expect
    .poll(
      async () => {
        const now = JSON.stringify([await boxOf(toolbar(page, id)), await boxOf(card(page, id))]);
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [150], timeout: 10_000, message: 'the camera comes to rest' },
    )
    .toBe(true);
  return { bar: await boxOf(toolbar(page, id)), c: await boxOf(card(page, id)), area: await boxOf(page.locator(`${SCENE} [data-canvas]`)) };
}

/** R14-GL6-G1, G2: the toolbar 6 to 8 px above the card's top and at least 6 px below the area's top, within its width. */
function expectToolbarAbove({ bar, c, area }: { bar: Box; c: Box; area: Box }): void {
  const gap = c.y - (bar.y + bar.height);
  expect(gap >= 6 - 0.5 && gap <= 8 + 0.5, `the toolbar 6 to 8 px above the card – never on its edge, its ring or below it (${gap.toFixed(1)} px)`).toBe(true);
  expect(bar.y, 'the toolbar at least 6 px below the area’s top edge').toBeGreaterThanOrEqual(area.y + 6 - 0.5);
  expect(bar.x + bar.width, 'the toolbar within the area’s width').toBeLessThanOrEqual(area.x + area.width + 0.5);
}

async function s9ToolbarInView(page: Page, touch: boolean): Promise<void> {
  // the row of notes 8 px below the area's top edge
  await openCanvasAt(page, { x: 0, y: 40, zoom: 1 }, 6);
  const before = await storedText(page, 'note-02');
  const c = await boxOf(card(page, NOTE_2));
  await writeAt(page, NOTE_2, { x: c.x + c.width / 2, y: c.y + c.height / 2 }, touch);
  // r14-gl6 Nachbesserung (R14-GL6-G1, G2, G4): the camera makes the toolbar's room above the card – never in its padding over the
  // first line, on its ring or below the card
  expectToolbarAbove(await restingToolbar(page, NOTE_2));
  const bold = await boxOf(cardTool(page, NOTE_2, 'Fett einfügen'));
  const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-cardtoolbar]'), { x: bold.x + bold.width / 2, y: bold.y + bold.height / 2 });
  expect(hit, 'a press on „Fett einfügen“ reaches the toolbar').toBe(true);
  await page.keyboard.press('Control+End');
  await pressTool(cardTool(page, NOTE_2, 'Fett einfügen'), touch);
  await page.keyboard.insertText('X');
  await saveAndExpect(page, 'note-02', `${before}**X**`);
}

/**
 * S17 (R14-GL6-G1, G2; Robin's picture N378-1: a high note at the area's top, its toolbar on the first line, the ring through it):
 * written there, the camera gives the toolbar its room – above the card, its first line free. Scrolled further (the card's top out
 * of view), the toolbar stays docked 6 px below the area's top, a layer above the card's ring, and the caret's line stays below it;
 * the writing goes on.
 */
async function s17HighNoteAtTop(page: Page, touch: boolean): Promise<void> {
  await highNote(page);
  const before = await storedText(page, 'note-01');
  await writeAt(page, NOTE, await emptySpot(page), touch);
  const rest = await restingToolbar(page, NOTE);
  expectToolbarAbove(rest);
  const first = await boxOf(writer(page).locator('.cm-line').first());
  expect(rest.bar.y + rest.bar.height, 'the toolbar above the note’s first line').toBeLessThanOrEqual(first.y);
  // moved out of the card into its controls: every button still a touch target at the touch
  if (touch) for (const button of await toolbar(page, NOTE).getByRole('button').all()) await expectTouchZiel(button, 44, { name: 'Formatknopf' });
  // the caret ten lines down, then the camera scrolled on until the card's top lies further out than the toolbar's room
  await page.keyboard.insertText(`${'\n'.repeat(10)}unten`);
  const free = { x: rest.c.x + rest.c.width + 120, y: rest.area.y + rest.area.height / 2 };
  await page.mouse.move(free.x, free.y);
  for (let i = 0; i < 4 && (await boxOf(card(page, NOTE))).y - rest.area.y > -(rest.bar.height + 30); i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(300);
  }
  const { bar, c, area } = await restingToolbar(page, NOTE);
  expect(c.y - area.y, 'the card’s top out of view').toBeLessThan(-(bar.height + 12));
  expect(Math.abs(bar.y - (area.y + 6)), 'docked 6 px below the area’s top').toBeLessThanOrEqual(1);
  // G2: where the ring's right side runs under the toolbar, the toolbar lies above it
  const ringX = c.x + c.width + 2;
  if (bar.x + bar.width > ringX + 1) {
    const onTop = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-cardtoolbar]'), { x: ringX, y: bar.y + bar.height / 2 });
    expect(onTop, 'the toolbar above the card’s ring').toBe(true);
  } else test.info().annotations.push({ type: 'S17', description: `toolbar ${Math.round(bar.width)} px, not past the ring` });
  await page.keyboard.insertText('X');
  await expect(field(page)).toBeFocused();
  const after = await restingToolbar(page, NOTE);
  const line = await boxOf(writer(page).locator('.cm-line', { hasText: 'untenX' }));
  // the line's box below the toolbar (the camera keeps the caret's glyphs 4 px clear of it, useWritingCamera.web)
  expect(line.y, 'the caret’s line below the docked toolbar').toBeGreaterThanOrEqual(after.bar.y + after.bar.height - 0.5);
  await saveAndExpect(page, 'note-01', `${before}${'\n'.repeat(10)}untenX`);
}

// ------------------------------------------------------------------------------------------------------- S5: other places

/** A task's details without a document: its empty area clicked writes a new one (r13-u14 styledDetails). */
async function detailsField(page: Page): Promise<{ scope: Locator; field: Locator }> {
  await gotoReady(page, '/');
  const id = await page.evaluate(
    () =>
      new Promise<string | undefined>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['items', 'item_documents'], 'readonly');
          const items = tx.objectStore('items').getAll();
          const links = tx.objectStore('item_documents').getAll();
          tx.oncomplete = () => {
            const linked = new Set((links.result as { itemId: string }[]).map((l) => l.itemId));
            db.close();
            resolve((items.result as { id: string; week: string; doneAt?: number }[]).find((i) => i.week === '2026-W41' && !i.doneAt && !linked.has(i.id))?.id);
          };
        };
      }),
  );
  expect(id, 'a task without a document in KW 41').toBeTruthy();
  await gotoReady(page, `/?item=${id}`);
  const scope = page.locator(`${SCENE} [data-panel="details"]`).filter({ visible: true }).first();
  await scope.locator('[data-emptyread]').click();
  const f = scope.getByRole('textbox', { name: 'Dokument' });
  await expect(f).toBeFocused();
  return { scope, field: f };
}

/** „Editor & Dateien“: a new document (the key n), its title, Enter – the field of the editor. */
async function editorField(page: Page): Promise<{ scope: Locator; field: Locator }> {
  await page.goto('/dateien');
  await expect(page.locator(`${SCENE} [data-library]`)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press('n');
  const title = page.getByRole('textbox', { name: 'Titel', exact: true }).filter({ visible: true }).first();
  await expect(title).toBeFocused();
  await page.keyboard.type('Einkaufsliste');
  await page.keyboard.press('Enter');
  // from 1180 beside the library in its pane, at 820 the document's own page (outside the tab scenes): the visible field named
  // exactly „Dokument“ (not „Dokumente durchsuchen“)
  const scope = page.locator('body');
  const f = scope.getByRole('textbox', { name: 'Dokument', exact: true }).filter({ visible: true }).first();
  await expect(f).toBeFocused();
  return { scope, field: f };
}

async function s5OtherPlaces(page: Page, touch: boolean): Promise<void> {
  for (const open of [detailsField, editorField]) {
    const { scope, field: f } = await open(page);
    const text = 'Anfang Milch Ende';
    await page.keyboard.insertText(text);
    await expect.poll(() => fieldValue(f)).toBe(text);
    const word = 'Milch';
    const at = text.indexOf(word);
    await f.evaluate((el, [a, b]) => (el as HTMLTextAreaElement).setSelectionRange(a, b), [at, at + word.length] as const);
    await expect.poll(() => marked(page)).toBe(word);
    await pressTool(toolButton(scope, 'Fett einfügen').filter({ visible: true }).first(), touch);
    await expect.poll(() => fieldValue(f), { message: `${open.name}: the marked word bold, the rest kept` }).toBe(text.replace(word, `**${word}**`));
    // the list switches the caret's line, nothing deleted
    await pressTool(toolButton(scope, 'Liste einfügen').filter({ visible: true }).first(), touch);
    await expect.poll(() => fieldValue(f)).toBe(`- ${text.replace(word, `**${word}**`)}`);
  }
}

// ------------------------------------------------------------------------------------------------------------ the projects

const CASES: [string, (page: Page, touch: boolean) => Promise<void>][] = [
  ['S1 (PW-1): a marked word made bold with the toolbar stays and is framed – the first and the last word of the note', s1BoldWord],
  ['S2 (PW-1, Robin’s picture): the whole text marked and made bold stays and is framed', s2BoldAll],
  ['S3 (PW-1): list, checkbox and code with the whole text marked switch the line or frame it, nothing deleted', s3LinePrefixAndCode],
  ['S4 (counter-check): Ctrl+B frames the whole text marked', s4CtrlB],
  ['S5 (PW-1): in the details field and in the Markdown editor bold frames the marked word, the list switches the line', s5OtherPlaces],
  ['S6 (PW-4, PW-5): without a selection bold gives „****“ with the caret between, the list switches the line, the table comes after it, code in an empty note marks „code“ in a fence', s6WithoutSelection],
  ['S7 (PW-2): a double press into the empty space of a high note marks nothing, the caret at the end', s7DoublePressEmpty],
  ['S8 (PW-3): a press into the empty space of a chosen high note writes at the end', s8PressEmpty],
  ['S9 (PW-13): the toolbar of a note at the area’s top edge stays in the area and takes a press', s9ToolbarInView],
  ['S17 (R14-GL6-G1, G2): a high note at the area’s top – the toolbar above it, its first line free; scrolled out, docked above the ring and the caret’s line', s17HighNoteAtTop],
];

test.describe('Pinnwand formatieren und Schreibmarke (r14-gl6), Maus 1440', { tag: ['@desktop', '@pinnwand', '@dokument'] }, () => {
  for (const [title, run] of CASES) test(title, ({ page }) => run(page, false));
});

test.describe('Pinnwand formatieren und Schreibmarke (r14-gl6), Touch 820 × 1180', { tag: ['@ipad', '@pinnwand', '@dokument'] }, () => {
  for (const [title, run] of CASES) test(title, ({ page }) => run(page, true));
});

test.describe('Pinnwand formatieren und Schreibmarke (r14-gl6), Touch 1180 × 820', { tag: ['@ipad', '@pinnwand', '@dokument'] }, () => {
  test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  for (const [title, run] of CASES) test(title, ({ page }) => run(page, true));
});
