// Paket r13-u14 – Markdown gestaltet schreiben (Auftrag runde13-oberflaeche, Paket U14 Anf. 1 bis 6, grobe Kriterien a bis c;
// U-E16, N069 Frage 3). The writing field is CodeMirror 6 (since the building-in without a
// switch; `localStorage['boardy.schreiben'] = 'textfeld'` is the way back). Geprüft im Browser (desktop, Maus 1440):
// - `## ` makes the line a heading in the reader's size and the hashes quiet (muted, one step smaller); `**` stays visible,
//   the text between is bold;
// - what is saved is exactly what was typed: letters, umlauts and emoji typed and inserted as dictation does (insertText), an
//   IME composition, a word replaced as autocorrect does, line breaks – byte for byte;
// - Strg+Z in the field: ten edits taken back one by one give exactly the starting text, Strg+Umschalt+Z brings them back; the
//   browser's own undo (beforeinput „historyUndo“, as from the context menu) takes one back too; an edit of a key or the toolbar
//   and the typing right after it are two steps (R13-U14-B6);
// - 50 kB pasted from the clipboard (Windows hands out `\r\n`) are saved as the pasted text with `\n` – as the textarea does;
// - HTML from the clipboard goes in as Markdown (usePasteAsMarkdown before CodeMirror's own paste);
// - every kind of line is drawn as high as the body text, and a line that becomes a heading moves nothing below (R13-U14-B1);
// - the way back: with 'textfeld' the field is the textarea again.
// Handy (Touch 390): writing on the details page – tap, type a heading and bold, the text saved as typed.
// Console errors fail every case (fixtures.ts).

import type { Locator, Page } from '@playwright/test';

import { expect, gotoReady, test } from './fixtures';
import { fieldValue } from './markdownField';

const SCENE = '[data-tabscene="active"]';
const details = (page: Page) => page.locator(`${SCENE} [data-panel="details"]`);
const docField = (scope: Locator) => scope.getByRole('textbox', { name: 'Dokument' });

/** An open task of the current week without a document (its details are opened over the address). */
async function taskWithoutDocument(page: Page): Promise<string> {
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
            const item = (items.result as { id: string; week: string; doneAt?: number }[]).find((i) => i.week === '2026-W41' && !i.doneAt && !linked.has(i.id));
            db.close();
            resolve(item?.id);
          };
        };
      }),
  );
  expect(id, 'a task without a document in KW 41').toBeTruthy();
  return id!;
}

/** Text of the first document of an item in the database ('' = none). */
async function storedDocument(page: Page, itemId: string): Promise<string> {
  return page.evaluate(
    (id) =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('boardy');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['item_documents', 'documents'], 'readonly');
          const links = tx.objectStore('item_documents').getAll();
          tx.oncomplete = () => {
            const link = (links.result as { itemId: string; documentId: string; sort: number }[]).filter((l) => l.itemId === id).sort((a, b) => a.sort - b.sort)[0];
            if (!link) {
              db.close();
              resolve('');
              return;
            }
            const get = db.transaction('documents', 'readonly').objectStore('documents').get(link.documentId);
            get.onsuccess = () => {
              resolve((get.result as { markdown?: string } | undefined)?.markdown ?? '');
              db.close();
            };
          };
        };
      }),
    itemId,
  );
}

/** The details of a task without a document, the styled field focused. */
async function styledDetails(page: Page): Promise<{ id: string; d: Locator; field: Locator }> {
  await gotoReady(page, '/');
  const id = await taskWithoutDocument(page);
  await gotoReady(page, `/?item=${id}`);
  const d = details(page);
  // r13-g10 (G10-E1): without a document the details show the empty area – a click on it writes
  await d.locator('[data-emptyread]').click();
  await expect(d.locator('[data-markdowninput="styled"]')).toBeVisible();
  const field = docField(d);
  await expect(field).toBeFocused();
  return { id, d, field };
}

/** Esc saves and reads; the saved text once the save has landed. */
async function saveAndRead(page: Page, id: string, expected: string): Promise<void> {
  await page.keyboard.press('Escape');
  await expect.poll(() => storedDocument(page, id)).toBe(expected);
}

test.describe('r13-u14: gestaltet schreiben (Probe), Maus 1440', { tag: ['@desktop', '@dokument', '@details'] }, () => {
  test('`## ` macht die Zeile groß und die Zeichen leise; `**` bleibt sichtbar, der Text dazwischen fett', async ({ page }) => {
    const { d, field } = await styledDetails(page);
    await page.keyboard.type('## Titel');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Text mit **fett** darin');
    const look = await field.evaluate((content) => {
      const lines = [...content.querySelectorAll('.cm-line')];
      const heading = lines.find((l) => l.textContent === '## Titel')!;
      const body = lines.find((l) => (l.textContent ?? '').startsWith('Text mit'))!;
      const marks = [...body.querySelectorAll('.cm-md-mark')].map((m) => m.textContent);
      const style = (el: Element | null) => (el ? getComputedStyle(el) : null);
      const hMark = style(heading.querySelector('.cm-md-mark'));
      const strong = style(body.querySelector('.cm-md-strong'));
      return {
        headingClass: heading.className,
        headingSize: style(heading)!.fontSize,
        headingLine: style(heading)!.lineHeight,
        bodySize: style(body)!.fontSize,
        bodyLine: style(body)!.lineHeight,
        bodyColor: style(body)!.color,
        hMarkText: heading.querySelector('.cm-md-mark')?.textContent,
        hMarkSize: hMark?.fontSize,
        hMarkColor: hMark?.color,
        marks,
        bodyMarkSize: style(body.querySelector('.cm-md-mark'))?.fontSize,
        bodyMarkColor: style(body.querySelector('.cm-md-mark'))?.color,
        strongText: body.querySelector('.cm-md-strong')?.textContent,
        strongWeight: strong?.fontWeight,
      };
    });
    // READER_STEPS.panel: body 15/27, h2 16; the heading keeps the body's line height (nothing below moves)
    expect(look.headingClass).toContain('cm-md-l-h2');
    expect([look.headingSize, look.bodySize]).toEqual(['16px', '15px']);
    expect(look.headingLine).toBe(look.bodyLine);
    // the hashes: a mark one step smaller than the heading (the body size), quiet
    expect([look.hMarkText, look.hMarkSize]).toEqual(['##', '15px']);
    expect(look.hMarkColor).not.toBe(look.bodyColor);
    // `**` stays visible as marks (small, quiet), the word between is bold
    expect(look.marks).toEqual(['**', '**']);
    expect(look.bodyMarkSize).toBe('13px');
    expect(look.bodyMarkColor).toBe(look.hMarkColor);
    expect([look.strongText, look.strongWeight]).toEqual(['fett', '700']);
    await expect(d.locator('[data-markdowninput="styled"]')).toContainText('**fett**');
  });

  test('gespeichert wird genau der getippte Text: Umlaute, Emoji, Diktat, Eingabemethode, Autokorrektur, Zeilenumbrüche', async ({ page }) => {
    const { id } = await styledDetails(page);
    await page.keyboard.type('# Grüße');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('- [ ] Maß halten');
    await page.keyboard.press('Enter');
    // dictation and the emoji picker insert text without keys
    await page.keyboard.insertText('Diktiert: äöü ÄÖÜ ß € 👍🏽 „Zitat“');
    // an input method composes, then commits
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 });
    await cdp.send('Input.imeSetComposition', { text: 'かな', selectionStart: 2, selectionEnd: 2 });
    await cdp.send('Input.insertText', { text: '仮名' });
    // autocorrect replaces the word before the caret
    await page.keyboard.type(' Teh');
    await page.keyboard.press('Shift+Control+ArrowLeft');
    await page.keyboard.insertText('The');
    // the list goes on with Enter (the app's list key), then a plain paragraph
    await page.keyboard.press('Enter');
    await page.keyboard.type('weiter');
    const expected = '# Grüße\n\n- [ ] Maß halten\n- [ ] Diktiert: äöü ÄÖÜ ß € 👍🏽 „Zitat“仮名 The\n- [ ] weiter';
    await saveAndRead(page, id, expected);
  });

  test('Strg+Z im Feld: zehn Schritte zurück geben genau den Anfangstext, Strg+Umschalt+Z wieder vor; das Rückgängig des Browsers geht auch', async ({ page }) => {
    const { id, field } = await styledDetails(page);
    /** The field's text (a short document: every line is drawn). */
    const fieldText = () => field.evaluate((content) => [...content.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'));
    const start = Array.from({ length: 10 }, (_, i) => `Zeile ${i + 1} **fett**`).join('\n');
    await page.keyboard.insertText(start);
    await expect.poll(fieldText).toBe(start);
    // ten edits on ten lines: not adjacent, so ten steps of the field's undo (no waiting for its grouping time)
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Control+Home');
      for (let k = 0; k < i; k++) await page.keyboard.press('ArrowDown');
      await page.keyboard.press('End');
      await page.keyboard.type(` +${i}`);
    }
    const lines = start.split('\n');
    const edited = lines.map((l, i) => `${l} +${i}`).join('\n');
    await expect.poll(fieldText).toBe(edited);
    for (let i = 0; i < 10; i++) await page.keyboard.press('Control+z');
    await expect.poll(fieldText).toBe(start);
    // redo: Strg+Y (Windows, D18) and Strg+Umschalt+Z, as in the textarea
    for (let i = 0; i < 5; i++) await page.keyboard.press('Control+y');
    await expect.poll(fieldText).toBe(lines.map((l, i) => (i < 5 ? `${l} +${i}` : l)).join('\n'));
    for (let i = 0; i < 5; i++) await page.keyboard.press('Control+Shift+Z');
    await expect.poll(fieldText).toBe(edited);
    // the browser's own undo (Bearbeiten → Rückgängig, context menu) arrives as beforeinput „historyUndo“: the last edit goes
    await field.evaluate((el) => el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true })));
    const lessOne = lines.map((l, i) => (i < 9 ? `${l} +${i}` : l)).join('\n');
    await expect.poll(fieldText).toBe(lessOne);
    await saveAndRead(page, id, lessOne);
  });

  test('R13-U14-B6: Strg+B und das gleich danach getippte Wort sind zwei Schritte – das erste Strg+Z nimmt nur das Wort, das zweite die Sterne', async ({ page }) => {
    const { id, field } = await styledDetails(page);
    const fieldText = () => field.evaluate((content) => [...content.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'));
    // all within CodeMirror's grouping time (500 ms): typing, the key's edit, typing
    await page.keyboard.type('Anfang ');
    await page.keyboard.press('Control+b');
    await page.keyboard.type('Wort');
    await expect.poll(fieldText).toBe('Anfang **Wort**');
    await page.keyboard.press('Control+z');
    await expect.poll(fieldText).toBe('Anfang ****');
    await page.keyboard.press('Control+z');
    await expect.poll(fieldText).toBe('Anfang ');
    // the toolbar's „Fett“ the same way: its edit and the letter typed right after are two steps. r14-gl6 (Grund N378, G-E14): the
    // button is Strg+B – without a selection „****“ with the caret between (before its snippet „ **fett**“ with a second space);
    // the expectation from the input
    const input = await fieldText();
    await details(page).getByRole('button', { name: 'Fett einfügen' }).click();
    await page.keyboard.type('X');
    await expect.poll(fieldText).toBe(`${input}**X**`);
    await page.keyboard.press('Control+z');
    await expect.poll(fieldText).toBe(`${input}****`);
    await saveAndRead(page, id, `${input}****`);
  });

  test('50 kB aus der Zwischenablage eingefügt: gespeichert wie eingefügt (Zeilenumbrüche als \\n wie im Textfeld)', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const { id } = await styledDetails(page);
    const block = (i: number) => `## Abschnitt ${i}\n\nAbsatz mit **fett**, *kursiv* und \`code\` – Größe ${i}.\n\n- [ ] Aufgabe ${i}\n\n\`\`\`\nlet x = ${i};\n\`\`\`\n\n`;
    let paste = '';
    for (let i = 0; paste.length < 50_000; i++) paste += block(i);
    await page.evaluate((t) => navigator.clipboard.writeText(t), paste);
    await page.keyboard.press('Control+V');
    // the end of the pasted text is on screen and styled (its last heading)
    await expect(details(page).locator('.cm-md-l-h2').last()).toBeVisible();
    await saveAndRead(page, id, paste);
  });

  test('HTML aus der Zwischenablage wird Markdown (vor dem Einfügen von CodeMirror)', async ({ page }) => {
    const { id, field } = await styledDetails(page);
    await page.keyboard.type('Vorher ');
    await field.evaluate((el) => {
      const data = new DataTransfer();
      data.setData('text/html', '<p>Ein <b>fetter</b> und <a href="https://beispiel.test">verlinkter</a> Satz.</p>');
      data.setData('text/plain', 'Ein fetter und verlinkter Satz.');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    const expected = 'Vorher Ein **fetter** und [verlinkter](https://beispiel.test) Satz.';
    await expect.poll(() => fieldValue(field)).toBe(expected);
    // the bold word styled, its marks quiet (one edit, so one step of the field's undo)
    await expect(field.locator('.cm-md-strong')).toHaveText('fetter');
    await saveAndRead(page, id, expected);
  });

  test('jede Zeilenart so hoch wie der Fließtext; wird eine Zeile zur Überschrift, rückt darunter nichts (R13-U14-B1)', async ({ page }) => {
    const { field } = await styledDetails(page);
    const doc = ['Ein Absatz', '# Eins', '## Zwei', '### Drei', '- Punkt', '- [ ] Aufgabe', '- [x] Erledigt', '> Zitat', 'Mit `code` und **fett** [L](x)', '```', 'let x = 1;', '```', '| A | B |', '| --- | --- |', '| 1 | 2 |', '', 'Zeile darunter'].join('\n');
    await page.keyboard.insertText(doc);
    await expect.poll(() => fieldValue(field)).toBe(doc);
    /** Drawn heights of all lines (all are on screen in this short text). */
    const heights = () => field.evaluate((el) => [...el.querySelectorAll('.cm-line')].map((l) => Math.round(l.getBoundingClientRect().height * 10) / 10));
    const drawn = await heights();
    expect(drawn).toHaveLength(17);
    expect(new Set(drawn), JSON.stringify(drawn)).toEqual(new Set([27]));
    // the first line becomes a heading while typing: the line below stays where it was
    const below = () => field.evaluate((el) => el.querySelectorAll('.cm-line')[1].getBoundingClientRect().top);
    const before = await below();
    await page.keyboard.press('Control+Home');
    await page.keyboard.type('# ');
    await expect(field.locator('.cm-line').first()).toHaveClass(/cm-md-l-h1/);
    expect(await below()).toBe(before);
    // closing inline code and bold on a plain line moves nothing either
    await page.keyboard.press('End');
    await page.keyboard.type(' `x` **y**');
    expect(await below()).toBe(before);
  });

  test('der Weg zurück: mit „textfeld“ ist das Feld wieder das Textfeld', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('boardy.schreiben', 'textfeld'));
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/?item=${id}`);
    // r13-g10 (G10-E1): the empty area writes on a click
    await details(page).locator('[data-emptyread]').click();
    const field = docField(details(page));
    await expect(field).toBeVisible();
    expect(await field.evaluate((el) => el.tagName)).toBe('TEXTAREA');
    await expect(details(page).locator('[data-markdowninput="styled"]')).toHaveCount(0);
  });
});

test.describe('r13-u14: gestaltet schreiben auf der Details-Seite, Handy 390', { tag: ['@mobile', '@dokument', '@details'] }, () => {
  test('Tipp ins Feld, Überschrift und Fett tippen: gestaltet, gespeichert wie getippt', async ({ page }) => {
    await gotoReady(page, '/');
    const id = await taskWithoutDocument(page);
    await gotoReady(page, `/item/${id}`);
    const d = page.locator('[data-panel="details"]').filter({ visible: true }).first();
    await page.waitForTimeout(400); // the route's opening window (D12)
    const field = docField(d);
    // r13-g10 (G10-E1): without a document a tap on the empty area writes
    await d.locator('[data-emptyread]').tap();
    await expect(field).toBeFocused();
    await page.keyboard.type('## Einkauf');
    await page.keyboard.press('Enter');
    await page.keyboard.type('**Brot** und Milch');
    const typed = '## Einkauf\n**Brot** und Milch';
    await expect.poll(() => fieldValue(field)).toBe(typed);
    // styled like reading: the heading line, the bold word, the marks quiet and smaller
    await expect(field.locator('.cm-line').first()).toHaveClass(/cm-md-l-h2/);
    await expect(field.locator('.cm-md-strong')).toHaveText('Brot');
    const sizes = await field.evaluate((el) => ({
      mark: getComputedStyle(el.querySelectorAll('.cm-line')[1].querySelector('.cm-md-mark')!).fontSize,
      text: getComputedStyle(el.querySelectorAll('.cm-line')[1]).fontSize,
    }));
    expect(parseFloat(sizes.mark)).toBeLessThan(parseFloat(sizes.text));
    // touch targets of the toolbar stay at least 44 px
    const chip = await d.getByRole('button', { name: 'Fett einfügen' }).boundingBox();
    expect(chip!.height).toBeGreaterThanOrEqual(43.5);
    await expect.poll(() => storedDocument(page, id)).toBe(typed);
  });
});
