// Paket r13-g16 – Mehrstufige Aufzählungen mit Tab (Auftrag runde13-gestaltung, Paket G16, G16-E1 to E7; N098 V420
//). Checked in the browser:
// (a) at all four places that write Markdown (Editor & Dateien, a document in the details, a pinboard note, a pinboard document):
//     „- a“, Enter, Tab, „b“, Enter, Tab, „c“ gives „- a\n    - b\n        - c“, the focus stays; Umschalt+Tab and Enter in an
//     empty sub-item lift one level each; reading shows `ul ul ul li` with „c“;
// (b) numbers: Tab under „1. a“ starts the sub-list with „    1. “, the reader nests `ol > li > ol`; Umschalt+Tab gives „2. “;
// (c) tasks: „- [ ] a“, Enter, Tab, „b“ gives „    - [ ] b“; ticking „b“ while reading ticks that line only;
// (d) the first item: Tab changes nothing and the focus stays; in a paragraph Tab leaves the field as before;
// (e) writing at 100 %: the levels' text starts 24 ± 4 px apart, an indented line as high as a plain one, the text saved byte-equal;
// (f) iPad (touch 820): „Einrücken“ and „Ausrücken“ in the details' toolbar and on the pinboard card's toolbar, at least 44 px, do
//     what Tab and Umschalt+Tab do; the details' toolbar in the rows balancedRowWidth gives; desktop: no such buttons.
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { boxOf, expect, gotoReady, openCanvasAt, test } from './fixtures';
import { expectFieldValue, fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const NOTE = 'canvas-allgemein~doc~note-01';
const DOC = 'canvas-allgemein~doc~lib-1';
const card = (page: Page, id: string): Locator => page.locator(`${SCENE} [data-canvascard="${id}"]`);
const details = (page: Page): Locator => page.locator('[data-panel="details"]').filter({ visible: true }).first();
const pane = (page: Page): Locator => page.locator(`${SCENE} [data-pane]`);

/** Ids of the open items of the current week without a document (KW 41 in the seed). */
async function itemsWithoutDocument(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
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
            resolve((items.result as { id: string; week: string; doneAt?: number }[]).filter((i) => i.week === '2026-W41' && !i.doneAt && !linked.has(i.id)).map((i) => i.id));
          };
        };
      }),
  );
}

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

interface Place {
  name: string;
  /** Opens the place and writes there: the empty field with the focus. */
  write(page: Page, touch?: boolean): Promise<Locator>;
  /** The reader that shows the text after Esc. */
  reader(page: Page): Locator;
}

/** „Editor & Dateien“: a new document (n, Enter) – the field has the focus. */
async function writeInFiles(page: Page): Promise<Locator> {
  await page.goto('/dateien');
  await expect(page.locator(`${SCENE} [data-library]`)).toBeVisible({ timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.keyboard.press('n');
  await expect(pane(page).getByRole('textbox', { name: 'Titel', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  const f = pane(page).getByRole('textbox', { name: 'Dokument' });
  await expect(f).toBeFocused();
  return f;
}

/** A task's details without a document: a click (a tap) on the empty area writes a new one. */
async function writeInDetails(page: Page, touch = false): Promise<Locator> {
  await gotoReady(page, '/');
  const ids = await itemsWithoutDocument(page);
  expect(ids.length, 'tasks without a document in KW 41').toBeGreaterThan(0);
  await gotoReady(page, `/?item=${ids[0]}`);
  const d = details(page);
  await expect(d.locator('[data-docsection="ready"]')).toBeVisible();
  const empty = d.locator('[data-emptyread]');
  await empty.scrollIntoViewIfNeeded();
  if (touch) await empty.tap();
  else await empty.click();
  const f = d.getByRole('textbox', { name: 'Dokument' });
  await expect(f).toBeFocused();
  return f;
}

/** A pinboard card written in: chosen by a click (tap), a second one writes; its text cleared. */
async function writeInCard(page: Page, id: string, touch = false): Promise<Locator> {
  await openCanvasAt(page, { x: 0, y: 0, zoom: 1 }, 6);
  const reader = card(page, id).locator('[data-reader]');
  await expect(reader).toBeVisible({ timeout: 30_000 });
  const b = await boxOf(reader);
  const at = { x: b.x + 20, y: b.y + 10 };
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(card(page, id)).toHaveAttribute('data-chosen', '1');
  // out of the double-click window: the second press writes with the caret there
  await page.waitForTimeout(600);
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  const f = page.locator(`${SCENE} [data-cardediting]`).getByRole('textbox', { name: 'Dokument' });
  await expect(f).toBeFocused();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await expectFieldValue(f, '');
  return f;
}

const PLACES: Place[] = [
  { name: 'Editor & Dateien', write: writeInFiles, reader: (page) => pane(page).locator('[data-reader]').first() },
  { name: 'Dokument in den Details', write: writeInDetails, reader: (page) => details(page).locator('[data-readcard="shown"] [data-reader]').first() },
  { name: 'Pinnwand-Notiz', write: (page, touch) => writeInCard(page, NOTE, touch), reader: (page) => card(page, NOTE).locator('[data-reader]') },
  { name: 'Pinnwand-Dokument', write: (page, touch) => writeInCard(page, DOC, touch), reader: (page) => card(page, DOC).locator('[data-reader]') },
];

const THREE = '- a\n    - b\n        - c';

/** Selects [from, to) of the field's text (it answers scripts like a textarea). */
const select = (f: Locator, from: number, to: number) => f.evaluate((el, [a, b]) => (el as HTMLTextAreaElement).setSelectionRange(a, b), [from, to]);

test.describe('r13-g16: Tab verschachtelt Listen (Maus 1440)', { tag: ['@desktop', '@dokument'] }, () => {
  for (const place of PLACES) {
    test(`(a) ${place.name}: Tab macht Unterpunkte, Umschalt+Tab und Enter im leeren Unterpunkt heben je eine Ebene; im Lesen ul ul ul`, async ({ page }) => {
      const f = await place.write(page);
      await page.keyboard.type('- a');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      await page.keyboard.type('b');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Tab');
      await page.keyboard.type('c');
      await expectFieldValue(f, THREE);
      await expect(f, 'Tab in a list line keeps the focus').toBeFocused();
      // Umschalt+Tab lifts „c“ one level, Tab takes it down again
      await page.keyboard.press('Shift+Tab');
      await expectFieldValue(f, '- a\n    - b\n    - c');
      await page.keyboard.press('Tab');
      await expectFieldValue(f, THREE);
      // Enter in the empty sub-item: one level up (G16-E4), then the next Enter one more
      await page.keyboard.press('Enter');
      await expectFieldValue(f, `${THREE}\n        - `);
      await page.keyboard.press('Enter');
      await expectFieldValue(f, `${THREE}\n    - `);
      await page.keyboard.press('Enter');
      await expectFieldValue(f, `${THREE}\n- `);
      await expect(f).toBeFocused();
      // back to the three levels, then reading
      await select(f, THREE.length, (await fieldValue(f)).length);
      await page.keyboard.press('Backspace');
      await expectFieldValue(f, THREE);
      await page.keyboard.press('Escape');
      const reader = place.reader(page);
      await expect(reader.locator('ul ul ul li').filter({ hasText: 'c' }), 'the reader nests three levels').toHaveCount(1);
      await expect(reader.locator('ul ul li').filter({ hasText: /^b/ })).toHaveCount(1);
    });
  }

  test('(b) Nummern: Tab unter „1. a“ beginnt die Unterliste mit „    1. “, im Lesen ol > li > ol; Umschalt+Tab gibt „2. “', async ({ page }) => {
    const f = await writeInFiles(page);
    await page.keyboard.type('1. a');
    await page.keyboard.press('Enter');
    await expectFieldValue(f, '1. a\n2. ');
    await page.keyboard.press('Tab');
    await expectFieldValue(f, '1. a\n    1. ');
    await page.keyboard.press('Shift+Tab');
    await expectFieldValue(f, '1. a\n2. ');
    await page.keyboard.press('Tab');
    await page.keyboard.type('b');
    await page.keyboard.press('Enter');
    await expectFieldValue(f, '1. a\n    1. b\n    2. ');
    await page.keyboard.type('c');
    await page.keyboard.press('Escape');
    const reader = pane(page).locator('[data-reader]').first();
    await expect(reader.locator('ol > li > ol > li').filter({ hasText: 'b' })).toHaveCount(1);
    await expect(reader.locator('ol > li > ol > li').filter({ hasText: 'c' })).toHaveCount(1);
  });

  test('(c) Kästchen: Tab macht „    - [ ] b“; im Lesen „b“ abhaken trifft nur diese Zeile', async ({ page }) => {
    const f = await writeInFiles(page);
    const id = new URL(page.url()).searchParams.get('doc')!;
    await page.keyboard.type('- [ ] a');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.type('b');
    await expectFieldValue(f, '- [ ] a\n    - [ ] b');
    await page.keyboard.press('Escape');
    const reader = pane(page).locator('[data-reader]').first();
    const boxes = reader.getByRole('checkbox');
    await expect(boxes).toHaveCount(2);
    await expect(reader.locator('ul ul li').getByRole('checkbox')).toHaveCount(1);
    await reader.locator('ul ul li').getByRole('checkbox').click();
    await expect.poll(() => storedText(page, id)).toBe('- [ ] a\n    - [x] b');
    await expect(boxes.first()).not.toBeChecked();
  });

  test('(d) erster Punkt: Tab ändert nichts, der Fokus bleibt; in einem Absatz verlässt Tab das Feld wie bisher', async ({ page }) => {
    const f = await writeInFiles(page);
    await page.keyboard.type('- a');
    await page.keyboard.press('Tab');
    await expectFieldValue(f, '- a');
    await expect(f).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expectFieldValue(f, '- a');
    await expect(f).toBeFocused();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Absatz');
    await expectFieldValue(f, '- a\n\nAbsatz');
    await page.keyboard.press('Tab');
    // the focus goes on (the document reads then: the field is gone)
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-markdownfield]')), { message: 'Tab outside a list is the focus change' }).toBe(false);
    await expect(pane(page).getByRole('button', { name: 'Einrücken' }), 'with the mouse no button').toHaveCount(0);
  });

  test('(e) Schreibfeld bei 100 %: Textanfänge der Ebenen je 24 ± 4 px auseinander, eingerückte Zeile so hoch wie eine normale, Text byte-gleich gespeichert', async ({ page }) => {
    const f = await writeInFiles(page);
    const id = new URL(page.url()).searchParams.get('doc')!;
    const text = `Text\n\n${THREE}\n- d\n  - alt`;
    await page.keyboard.insertText(text);
    await expectFieldValue(f, text);
    const lines = await f.evaluate((el) =>
      [...el.querySelectorAll('.cm-line')].map((line) => {
        // the first character that is not a space: its rectangle
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const i = (n as Text).data.search(/[^ ]/);
          if (i < 0) continue;
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + 1);
          return { x: r.getBoundingClientRect().left, h: line.getBoundingClientRect().height, text: line.textContent ?? '' };
        }
        return { x: Number.NaN, h: line.getBoundingClientRect().height, text: line.textContent ?? '' };
      }),
    );
    const at = (t: string) => lines.find((l) => l.text === t)!;
    const [a, b, c] = [at('- a'), at('    - b'), at('        - c')];
    const step1 = b.x - a.x;
    const step2 = c.x - b.x;
    test.info().annotations.push({ type: 'Ebenen', description: `Ebene 1→2 ${step1.toFixed(1)} px, 2→3 ${step2.toFixed(1)} px, alt (2 Leerzeichen) ${(at('  - alt').x - at('- d').x).toFixed(1)} px; Zeilenhöhen ${lines.map((l) => l.h).join(', ')}` });
    expect(Math.abs(step1 - 24), `level 1 → 2: ${step1}`).toBeLessThanOrEqual(4);
    expect(Math.abs(step2 - 24), `level 2 → 3: ${step2}`).toBeLessThanOrEqual(4);
    // an older text's 2 spaces a level: drawn as wide as a level too
    expect(Math.abs(at('  - alt').x - at('- d').x - 24)).toBeLessThanOrEqual(4);
    for (const l of [b, c, at('  - alt')]) expect(Math.abs(l.h - at('Text').h), `line „${l.text}“ as high as a plain one`).toBeLessThanOrEqual(0.5);
    await f.screenshot({ path: test.info().outputPath('schreiben-ebenen.png') });
    await expect.poll(() => storedText(page, id)).toBe(text);
    await page.keyboard.press('Escape');
    const reader = pane(page).locator('[data-reader]').first();
    await expect(reader.locator('ul ul ul li')).toHaveCount(1);
    await reader.screenshot({ path: test.info().outputPath('lesen-ebenen.png') });
    expect(await storedText(page, id), 'reading changes no character').toBe(text);
  });
});

/** Rows of the buttons named `names` in `scope` (their distinct heights) and the height they take. */
async function toolbarRows(scope: Locator, names: readonly string[]): Promise<{ rows: number; height: number; count: number }> {
  const boxes = [];
  for (const name of names) {
    const b = scope.getByRole('button', { name, exact: true });
    if ((await b.count()) === 0) continue;
    boxes.push(await boxOf(b.first()));
  }
  const tops = [...new Set(boxes.map((b) => Math.round(b.y)))];
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { rows: tops.length, height: Math.round(bottom - top), count: boxes.length };
}

const TOOLS = ['Fett einfügen', 'Überschrift: Zeile als H1, H2, H3 oder Text (Strg+1/2/3)', 'Liste einfügen', 'Checkbox einfügen', 'Einrücken', 'Ausrücken', 'Tabelle einfügen', 'Code einfügen', 'Bild einfügen'];

test.describe('r13-g16: Einrücken und Ausrücken am Touch (iPad hoch 820)', { tag: ['@ipad', '@dokument'] }, () => {
  test('(f) Details: beide Knöpfe ≥ 44 px wirken wie Tab und Umschalt+Tab; die Leiste in den Zeilen von balancedRowWidth', async ({ page }) => {
    const f = await writeInDetails(page, true);
    const d = details(page);
    await page.keyboard.insertText('- a\n- b');
    const inBtn = d.getByRole('button', { name: 'Einrücken', exact: true });
    const outBtn = d.getByRole('button', { name: 'Ausrücken', exact: true });
    for (const b of [inBtn, outBtn]) {
      const box = await boxOf(b);
      expect(box.width, 'at least 44 px').toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    // the toolbar: its rows as balancedRowWidth shares them in the field's width
    const bar = await toolbarRows(d, TOOLS);
    const width = (await boxOf(d.locator('[data-markdownfield]').first())).width;
    const fit = Math.max(1, Math.floor((width + 4) / (44 + 4)));
    const expected = Math.ceil(bar.count / fit);
    test.info().annotations.push({ type: 'Werkzeugleiste Details', description: `${bar.count} Knöpfe, Breite ${Math.round(width)} px, ${bar.rows} Zeilen (balancedRowWidth: ${expected}), Höhe ${bar.height} px` });
    expect(bar.rows).toBeLessThanOrEqual(expected);
    // R13-G16-B2: the pair stays together – „Einrücken“ and „Ausrücken“ side by side in one row
    const [inBox, outBox] = [await boxOf(inBtn), await boxOf(outBtn)];
    expect(Math.abs(inBox.y - outBox.y), 'Einrücken and Ausrücken in one row').toBeLessThanOrEqual(1);
    expect(outBox.x).toBeGreaterThan(inBox.x);
    await page.screenshot({ path: test.info().outputPath('leiste-details-820.png'), clip: await boxOf(d.locator('[data-markdownfield]').first()).then((b) => ({ x: b.x, y: b.y, width: b.width, height: Math.min(b.height, 220) })) });
    await inBtn.tap();
    await expectFieldValue(f, '- a\n    - b');
    await expect(f).toBeFocused();
    await outBtn.tap();
    await expectFieldValue(f, '- a\n- b');
    // the first item: nothing moves
    await select(f, 1, 1);
    await inBtn.tap();
    await expectFieldValue(f, '- a\n- b');
  });

  test('(f) Pinnwand-Karte: beide Knöpfe in der schwebenden Leiste, ≥ 44 px, wirken wie Tab und Umschalt+Tab', async ({ page }) => {
    const f = await writeInCard(page, NOTE, true);
    await page.keyboard.insertText('- a\n- b');
    // r14-gl6 Nachbesserung: the floating toolbar lies with the card's controls (above its ring), not in the card
    const bar = page.locator(`${SCENE} [data-cardtoolbar="${NOTE}"]`);
    const inBtn = bar.getByRole('button', { name: 'Einrücken', exact: true });
    const outBtn = bar.getByRole('button', { name: 'Ausrücken', exact: true });
    for (const b of [inBtn, outBtn]) {
      const box = await boxOf(b);
      expect(box.width, 'at least 44 px').toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const rows = await toolbarRows(bar, TOOLS);
    const box = await boxOf(bar);
    test.info().annotations.push({ type: 'Werkzeugleiste Pinnwand', description: `${rows.count} Knöpfe, ${rows.rows} Zeile(n), Leiste ${Math.round(box.width)} × ${Math.round(box.height)} px` });
    await page.screenshot({ path: test.info().outputPath('leiste-pinnwand-820.png'), clip: { x: Math.max(0, box.x - 8), y: Math.max(0, box.y - 8), width: Math.min(box.width + 16, 820), height: box.height + 120 } });
    await inBtn.tap();
    await expectFieldValue(f, '- a\n    - b');
    await outBtn.tap();
    await expectFieldValue(f, '- a\n- b');
  });
});

test.describe('r13-g16: ohne Touch keine Knöpfe (Maus 1440)', { tag: ['@desktop', '@dokument'] }, () => {
  test('(f) Details und Pinnwand-Karte: keine Knöpfe „Einrücken“ und „Ausrücken“; der Knopf „Liste“ nennt Tab im Tooltip', async ({ page }) => {
    await writeInDetails(page);
    const d = details(page);
    await expect(d.getByRole('button', { name: 'Fett einfügen' })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Einrücken' })).toHaveCount(0);
    await expect(d.getByRole('button', { name: 'Ausrücken' })).toHaveCount(0);
    expect(await d.getByRole('button', { name: 'Liste einfügen' }).getAttribute('title')).toBe('Liste (Tab rückt ein, Umschalt+Tab rückt aus)');
    await writeInCard(page, NOTE);
    const bar = page.locator(`${SCENE} [data-cardtoolbar="${NOTE}"]`);
    await expect(bar.getByRole('button', { name: 'Fett einfügen' })).toBeVisible();
    await expect(bar.getByRole('button', { name: 'Einrücken' })).toHaveCount(0);
  });
});
